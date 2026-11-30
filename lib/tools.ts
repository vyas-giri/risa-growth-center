/** Tools the copilot can call. Read tools query live data; write tools only PROPOSE changes. */
import { q } from "./db";
import { overview, campaignMetrics, weekly, engagement, showupByEngagement, meta } from "./analytics";
import { listTasks, listTargets, CampaignPatch, TaskInput } from "./actions";

export interface Proposal {
  kind: "create_task" | "update_campaign";
  summary: string;
  payload: Record<string, unknown>;
  reason: string;
}

export interface ToolContext {
  asOf: string;
  proposals: Proposal[];
}

type Json = Record<string, any>;

const asOfParam = {
  type: "string",
  description: "Snapshot date YYYY-MM-DD (end of that day, Asia/Kolkata). Omit to use the date selected in the dashboard.",
};

export const TOOL_SPECS = [
  {
    name: "get_overview",
    description:
      "Whole-event funnel as of a date: identified external people, registered, confirmed/cancelled/waitlisted, verified visitors, conversion rates, spend, cost per registration/visitor, the target version in force and progress vs goals, budget used, and (before the event) a labelled projection.",
    parameters: { type: "object", properties: { as_of: asOfParam } },
  },
  {
    name: "get_campaigns",
    description:
      "Per-campaign metrics as of a date: spend, anonymous impressions/clicks/sessions, identified people (first-touch), registrations, confirmed, cancelled, waitlisted, verified visitors, conversion and show-up %, cost per identified/registration/visitor, share of spend and registrations, planned budget used %, last-14-day registrations/spend/cost per registration, the scale/stop lines, and the Scale/Change/Stop signal with its reason.",
    parameters: {
      type: "object",
      properties: {
        as_of: asOfParam,
        campaign_ids: { type: "array", items: { type: "string" }, description: "Optional campaign IDs like C01. Omit for all." },
      },
    },
  },
  {
    name: "get_weekly_trend",
    description: "Weekly (Monday-start) identified people, registrations, spend, verified visitors and cost per registration up to a date, overall or for one campaign.",
    parameters: { type: "object", properties: { as_of: asOfParam, campaign_id: { type: "string" } } },
  },
  {
    name: "get_engagement",
    description: "Counts of identified interaction events (page visits, registration starts, brochure downloads, nurture emails sent/opened/clicked, questions, opt-outs) as of a date, overall or for one campaign.",
    parameters: { type: "object", properties: { as_of: asOfParam, campaign_id: { type: "string" } } },
  },
  {
    name: "get_showup_by_engagement",
    description: "For confirmed registrants: show-up % with vs without each engagement type (e.g. brochure download, nurture email). Correlation only, not proof of cause. Only meaningful after the event.",
    parameters: { type: "object", properties: { as_of: asOfParam } },
  },
  {
    name: "get_target_versions",
    description: "All versions of targets and approved budget with their effective dates.",
    parameters: { type: "object", properties: {} },
  },
  {
    name: "list_tasks",
    description: "Tasks in the campaign management tool, optionally filtered by status (todo, doing, done) or campaign ID.",
    parameters: { type: "object", properties: { status: { type: "string", enum: ["todo", "doing", "done"] }, campaign_id: { type: "string" } } },
  },
  {
    name: "run_sql",
    description:
      "Read-only SQL (one SELECT or WITH query, max 200 rows) for questions the other tools don't cover. Use the deduplicated views: v_people(person_id, person_type, first_seen_at, first_touch_source, first_campaign_id), v_registrations(registration_id, person_id, campaign_id, registered_at), v_history(history_id, registration_id, effective_at, status), v_checkins(event_id, person_id, registration_id, occurred_at, result, verification, source), v_interactions(interaction_id, person_id, campaign_id, occurred_at, event_type, detail), v_daily(activity_id, campaign_id, activity_date, impressions, clicks, reported_reach, landing_page_sessions, registration_starts, marketing_spend_inr, platform), and tables campaigns, targets, tasks. Timestamps are Asia/Kolkata wall time. Respect the snapshot: filter to < the day after as_of. Latest status per registration = DISTINCT ON (registration_id) ... ORDER BY effective_at DESC. Verified visitor = external person with result='admitted' AND verification='verified'.",
    parameters: { type: "object", properties: { query: { type: "string" } }, required: ["query"] },
  },
  {
    name: "calculate",
    description: "Exact arithmetic. Pass an expression with numbers, + - * / ( ) and %. Use for every derived number you state that no tool returned directly.",
    parameters: { type: "object", properties: { expression: { type: "string" } }, required: ["expression"] },
  },
  {
    name: "propose_task",
    description: "Propose a new task in the management tool. It is NOT created until the user clicks Confirm. Use after recommending an action.",
    parameters: {
      type: "object",
      properties: {
        title: { type: "string" },
        campaign_id: { type: "string" },
        owner_name: { type: "string" },
        due_date: { type: "string", description: "YYYY-MM-DD" },
        priority: { type: "string", enum: ["high", "medium", "low"] },
        reason: { type: "string", description: "The evidence behind the task, with the numbers." },
      },
      required: ["title", "reason"],
    },
  },
  {
    name: "propose_campaign_change",
    description: "Propose changing a campaign's status (active/paused/stopped), owner, planned budget or scale/stop lines. Not applied until the user clicks Confirm.",
    parameters: {
      type: "object",
      properties: {
        campaign_id: { type: "string" },
        status: { type: "string", enum: ["active", "paused", "stopped"] },
        owner_name: { type: "string" },
        planned_budget_inr: { type: "integer" },
        scale_cpr_inr: { type: "integer" },
        stop_cpr_inr: { type: "integer" },
        reason: { type: "string" },
      },
      required: ["campaign_id", "reason"],
    },
  },
] as const;

// ---- safe arithmetic --------------------------------------------------------
export function calculate(expr: string): number {
  const s = expr.replace(/,/g, "").replace(/₹/g, "");
  let i = 0;
  const peek = () => s[i];
  const skip = () => { while (s[i] === " ") i++; };
  function num(): number {
    skip();
    if (peek() === "(") { i++; const v = add(); skip(); if (s[i++] !== ")") throw new Error("Missing )"); return post(v); }
    if (peek() === "-") { i++; return -num(); }
    const m = s.slice(i).match(/^\d+(\.\d+)?/);
    if (!m) throw new Error(`Unexpected '${s.slice(i, i + 8)}'`);
    i += m[0].length;
    return post(Number(m[0]));
  }
  function post(v: number) { skip(); if (peek() === "%") { i++; return v / 100; } return v; }
  function mul(): number {
    let v = num();
    for (;;) { skip(); const c = peek(); if (c === "*" || c === "/") { i++; const r = num(); v = c === "*" ? v * r : v / r; } else return v; }
  }
  function add(): number {
    let v = mul();
    for (;;) { skip(); const c = peek(); if (c === "+" || c === "-") { i++; const r = mul(); v = c === "+" ? v + r : v - r; } else return v; }
  }
  const v = add();
  skip();
  if (i < s.length) throw new Error(`Unexpected '${s.slice(i)}'`);
  if (!isFinite(v)) throw new Error("Result is not a finite number (division by zero?)");
  return Math.round(v * 1e6) / 1e6;
}

// ---- read-only SQL guard -----------------------------------------------------
const FORBIDDEN = /\b(insert|update|delete|drop|alter|create|grant|revoke|truncate|copy|call|do|set|reset|vacuum|analyze|listen|notify|lock|prepare|execute|pg_sleep|pg_read|dblink|lo_)\w*\b/i;

export function guardSql(query: string): string {
  let s = query.trim().replace(/;+\s*$/, "");
  if (s.includes(";")) throw new Error("Only one statement is allowed.");
  if (!/^(select|with)\b/i.test(s)) throw new Error("Only SELECT or WITH queries are allowed.");
  if (FORBIDDEN.test(s)) throw new Error("The query contains a keyword that is not allowed in read-only mode.");
  if (/--|\/\*/.test(s)) throw new Error("Comments are not allowed.");
  return `SELECT * FROM (${s}) AS copilot_query LIMIT 200`;
}

function validDate(d: unknown, fallback: string) {
  return typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : fallback;
}

export async function runTool(name: string, args: Json, ctx: ToolContext): Promise<unknown> {
  const asOf = validDate(args.as_of, ctx.asOf);
  switch (name) {
    case "get_overview":
      return overview(asOf);
    case "get_campaigns": {
      const rows = await campaignMetrics(asOf);
      const ids: string[] | undefined = Array.isArray(args.campaign_ids) && args.campaign_ids.length ? args.campaign_ids : undefined;
      return { as_of: asOf, campaigns: ids ? rows.filter((r) => ids.includes(r.campaign_id)) : rows };
    }
    case "get_weekly_trend":
      return { as_of: asOf, campaign_id: args.campaign_id || "all", weeks: await weekly(asOf, args.campaign_id || null) };
    case "get_engagement":
      return engagement(asOf, args.campaign_id || null);
    case "get_showup_by_engagement":
      return { as_of: asOf, note: "Correlation among confirmed registrants, not proof of cause.", rows: await showupByEngagement(asOf) };
    case "get_target_versions":
      return { versions: await listTargets() };
    case "list_tasks":
      return { tasks: await listTasks({ status: args.status, campaign_id: args.campaign_id }) };
    case "run_sql": {
      const sql = guardSql(String(args.query || ""));
      const rows = await q(sql);
      return { rows, row_count: rows.length, truncated: rows.length === 200 };
    }
    case "calculate":
      return { expression: args.expression, result: calculate(String(args.expression || "")) };
    case "propose_task": {
      const payload = TaskInput.parse({
        title: args.title,
        campaign_id: args.campaign_id || null,
        owner_name: args.owner_name || null,
        due_date: args.due_date || null,
        priority: args.priority || "medium",
        reason: args.reason,
        created_by: "copilot",
      });
      if (payload.campaign_id) {
        const c = await q(`SELECT owner_name FROM campaigns WHERE campaign_id=$1`, [payload.campaign_id]);
        if (!c.length) throw new Error(`No campaign ${payload.campaign_id}`);
        if (!payload.owner_name) payload.owner_name = c[0].owner_name;
      }
      ctx.proposals.push({ kind: "create_task", summary: payload.title, payload, reason: String(args.reason) });
      return { status: "proposed", awaiting_user_confirmation: true, task: payload };
    }
    case "propose_campaign_change": {
      const { campaign_id, reason, ...rest } = args;
      const patch = CampaignPatch.parse(Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined && v !== null)));
      const c = await q(`SELECT campaign_name FROM campaigns WHERE campaign_id=$1`, [campaign_id]);
      if (!c.length) throw new Error(`No campaign ${campaign_id}`);
      if (!Object.keys(patch).length) throw new Error("No change given");
      const summary = `${c[0].campaign_name}: ` + Object.entries(patch).map(([k, v]) => `${k} → ${v}`).join(", ");
      ctx.proposals.push({ kind: "update_campaign", summary, payload: { campaign_id, patch }, reason: String(reason) });
      return { status: "proposed", awaiting_user_confirmation: true, campaign_id, patch };
    }
    default:
      throw new Error(`Unknown tool ${name}`);
  }
}

export async function systemPrompt(asOf: string) {
  const m = await meta();
  const camps = m.campaigns.map((c: any) => `${c.campaign_id} ${c.campaign_name} (owner ${c.owner_name}, ${c.status})`).join("; ");
  const ev = m.event;
  return `You are the AI Growth Analyst inside the CampusFest attendee-growth command center. The team uses you to understand performance, diagnose problems and decide what to scale, change or stop.

DATA YOU CAN REACH (only through tools): ${ev.event_name}, a two-day event ${ev.event_starts_at} to ${ev.event_ends_at} (${ev.timezone}). Records cover ${ev.history_start} to ${ev.history_end}. Campaigns: ${camps}.
The dashboard's selected snapshot date is ${asOf}. Use it unless the user names another date. Nothing after the snapshot date may be used for that snapshot.

DEFINITIONS: Verified visitor = distinct external person with an admitted + verified check-in. Identified people are attributed to their first-touch campaign; registrations to the registration's campaign. Show-up = verified visitors ÷ registrants of that campaign. Spend = net ledger (credits are negative). Impressions, clicks, sessions and registration starts are anonymous counts, not people. Signals use last-14-day cost per registration against each campaign's scale and stop lines.

RULES
1. Every number you state must come from a tool result in this conversation. Never use general knowledge or invent figures. Call tools again for follow-up questions if the data might differ (other date, campaign, metric).
2. Use the calculate tool for any arithmetic you do yourself (differences, ratios, sums, projections).
3. Separate evidence from assumptions. Label projections and assumptions as such.
4. If the data cannot answer (e.g. demographics, gender, colleges, ticket revenue, satisfaction, competitor events, causes the data doesn't show), say so plainly, say what data would answer it, and offer the closest thing the data does show. Correlation is not causation: say so when relevant.
5. When you recommend an action, give the reason with numbers and the threshold it relates to. If the user wants it tracked or asks you to act, call propose_task or propose_campaign_change. These only create a proposal that the user must confirm in the UI; never claim a change was made.
6. Be concise: lead with the answer, then up to 5 bullets of evidence, then any recommendation. Use ₹ for money. Mention the snapshot date you used.`;
}
