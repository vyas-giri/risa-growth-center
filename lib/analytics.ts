/**
 * Every metric is computed for a selected date ("as of"): the end of that day, Asia/Kolkata.
 * Rules from the dataset guide:
 *  - deduplicated source IDs (v_* views)
 *  - latest registration-status version at or before the snapshot
 *  - verified visitor = distinct external person with an admitted + verified check-in
 *  - spend = net posted ledger (negatives are credits) on or before the date
 *  - nothing dated after the snapshot is used
 */
import { q } from "./db";

export const r1 = (x: number | null) => (x === null || !isFinite(x) ? null : Math.round(x * 10) / 10);
const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : null);
const money = (a: number, b: number) => (b > 0 ? Math.round(a / b) : null);

export function cutoffOf(asOf: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(asOf)) throw new Error(`as_of must be YYYY-MM-DD, got ${asOf}`);
  const d = new Date(asOf + "T00:00:00Z");
  if (isNaN(d.getTime())) throw new Error(`Invalid date ${asOf}`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10) + " 00:00:00"; // exclusive upper bound
}

function addDays(date: string, n: number) {
  const d = new Date(date + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Common CTEs. $1 = exclusive cutoff timestamp. */
const BASE = `
ext AS (SELECT * FROM v_people WHERE person_type = 'external' AND first_seen_at < $1),
regs AS (
  SELECT r.* FROM v_registrations r
  JOIN v_people p ON p.person_id = r.person_id AND p.person_type = 'external'
  WHERE r.registered_at < $1
),
latest AS (
  SELECT DISTINCT ON (registration_id) registration_id, status, effective_at
  FROM v_history WHERE effective_at < $1
  ORDER BY registration_id, effective_at DESC, history_id DESC
),
reg_status AS (
  SELECT r.registration_id, r.person_id, r.campaign_id, r.registered_at, COALESCE(l.status, 'interested') AS status
  FROM regs r LEFT JOIN latest l USING (registration_id)
),
visitors AS (
  SELECT DISTINCT c.person_id FROM v_checkins c
  JOIN v_people p ON p.person_id = c.person_id AND p.person_type = 'external'
  WHERE c.result = 'admitted' AND c.verification = 'verified' AND c.occurred_at < $1
)`;

export async function meta() {
  const ev = (await q(`SELECT event_name, history_start::text, history_end::text, event_starts_at::text, event_ends_at::text, timezone, currency FROM event LIMIT 1`))[0];
  const camps = await q(`SELECT campaign_id, campaign_name, channel, owner_name, status FROM campaigns ORDER BY campaign_id`);
  return { event: ev, campaigns: camps };
}

export async function overview(asOf: string) {
  const cut = cutoffOf(asOf);
  const [row] = await q(
    `WITH ${BASE}
    SELECT
      (SELECT count(*) FROM ext)::int AS identified,
      (SELECT count(*) FROM ext WHERE first_touch_source = 'campaign')::int AS identified_from_campaigns,
      (SELECT count(DISTINCT person_id) FROM reg_status)::int AS registered,
      (SELECT count(DISTINCT person_id) FROM reg_status WHERE status = 'confirmed')::int AS confirmed,
      (SELECT count(DISTINCT person_id) FROM reg_status WHERE status = 'cancelled')::int AS cancelled,
      (SELECT count(DISTINCT person_id) FROM reg_status WHERE status = 'waitlisted')::int AS waitlisted,
      (SELECT count(DISTINCT person_id) FROM reg_status WHERE status = 'interested')::int AS interested,
      (SELECT count(*) FROM visitors)::int AS visitors,
      (SELECT count(*) FROM visitors v WHERE v.person_id IN (SELECT person_id FROM reg_status))::int AS visitors_registered,
      (SELECT count(*) FROM visitors v WHERE v.person_id IN (SELECT person_id FROM reg_status WHERE status='confirmed'))::int AS visitors_confirmed,
      (SELECT COALESCE(sum(marketing_spend_inr),0) FROM v_daily WHERE activity_date < $1::date)::int AS spend`,
    [cut],
  );
  const [tg] = await q(
    `SELECT target_version, effective_at::text, identified_external_people_goal AS identified_goal, registration_goal,
            unique_external_visitors_goal AS visitors_goal, marketing_budget_inr AS budget
     FROM targets WHERE effective_at < $1 ORDER BY effective_at DESC, row_id DESC LIMIT 1`,
    [cut],
  );
  const ev = (await q(`SELECT history_start::text, event_starts_at::text, event_ends_at::text FROM event LIMIT 1`))[0];
  const settings = await getSettings();

  // Pace: registrations in the last 14 days, projected to event start (before the event only).
  const winStart = addDays(asOf, -13) + " 00:00:00";
  const [recent] = await q(
    `WITH ${BASE} SELECT count(DISTINCT person_id)::int AS regs14 FROM reg_status WHERE registered_at >= $2`,
    [cut, winStart],
  );
  const eventStart = ev.event_starts_at.slice(0, 10);
  const daysLeft = Math.max(0, Math.round((Date.parse(eventStart) - Date.parse(asOf)) / 86400000));
  const phase = asOf < eventStart ? "pre_event" : asOf <= ev.event_ends_at.slice(0, 10) ? "during_event" : "post_event";
  const ratePerDay = recent.regs14 / 14;
  const confirmedShare = row.registered > 0 ? row.confirmed / row.registered : 0;
  let projection: Record<string, unknown>;
  if (phase === "pre_event") {
    const projRegs = row.registered + ratePerDay * daysLeft;
    const projVisitors = projRegs * confirmedShare * settings.assumed_showup + settings.assumed_walkins;
    projection = {
      method: "Registrations: current + last-14-day daily rate × days to event. Visitors: projected registrations × current confirmed share × assumed show-up rate + assumed walk-ins.",
      days_to_event: daysLeft,
      registrations_per_day_last_14: r1(ratePerDay),
      projected_registrations: Math.round(projRegs),
      projected_visitors: Math.round(projVisitors),
      assumptions: { assumed_showup_rate: settings.assumed_showup, assumed_walkins: settings.assumed_walkins },
      is_assumption: true,
    };
  } else {
    projection = { method: phase === "post_event" ? "Event finished: visitors are final actuals." : "Event in progress: visitors are actuals so far.", is_assumption: false };
  }

  return {
    as_of: asOf,
    phase,
    funnel: {
      identified_external_people: row.identified,
      identified_from_campaigns: row.identified_from_campaigns,
      registered_people: row.registered,
      confirmed: row.confirmed,
      cancelled: row.cancelled,
      waitlisted: row.waitlisted,
      still_interested: row.interested,
      verified_visitors: row.visitors,
      visitors_who_registered: row.visitors_registered,
      walk_in_or_unregistered_visitors: row.visitors - row.visitors_registered,
      showup_rate_confirmed_pct: phase === "pre_event" ? null : pct(row.visitors_confirmed, row.confirmed),
    },
    conversion_pct: {
      identified_to_registered: pct(row.registered, row.identified),
      registered_to_confirmed: pct(row.confirmed, row.registered),
      registered_to_visitor: phase === "pre_event" ? null : pct(row.visitors_registered, row.registered),
    },
    spend_inr: row.spend,
    cost_per_registration_inr: money(row.spend, row.registered),
    cost_per_visitor_inr: phase === "pre_event" ? null : money(row.spend, row.visitors),
    targets: tg
      ? {
          version: tg.target_version,
          effective_at: tg.effective_at,
          identified_goal: tg.identified_goal,
          registration_goal: tg.registration_goal,
          visitors_goal: tg.visitors_goal,
          budget_inr: tg.budget,
          identified_vs_goal_pct: pct(row.identified, tg.identified_goal),
          registrations_vs_goal_pct: pct(row.registered, tg.registration_goal),
          visitors_vs_goal_pct: pct(row.visitors, tg.visitors_goal),
          budget_used_pct: pct(row.spend, tg.budget),
          budget_remaining_inr: tg.budget - row.spend,
        }
      : null,
    projection,
  };
}

export interface CampaignRow {
  campaign_id: string;
  campaign_name: string;
  channel: string;
  owner_name: string;
  status: string;
  planned_budget_inr: number | null;
  impressions: number;
  clicks: number;
  landing_page_sessions: number;
  anonymous_registration_starts: number;
  spend_inr: number;
  identified: number;
  registered: number;
  confirmed: number;
  cancelled: number;
  waitlisted: number;
  visitors: number;
  identified_to_registered_pct: number | null;
  showup_pct: number | null;
  cost_per_identified_inr: number | null;
  cost_per_registration_inr: number | null;
  cost_per_visitor_inr: number | null;
  share_of_spend_pct: number | null;
  share_of_registrations_pct: number | null;
  budget_used_pct: number | null;
  last14_registrations: number;
  last14_spend_inr: number;
  last14_cost_per_registration_inr: number | null;
  scale_cpr_inr: number | null;
  stop_cpr_inr: number | null;
  signal: "Scale" | "Change" | "Stop" | "Paused" | "No recent activity";
  signal_reason: string;
}

export async function campaignMetrics(asOf: string): Promise<CampaignRow[]> {
  const cut = cutoffOf(asOf);
  const winStart = addDays(asOf, -13);
  const rows = await q(
    `WITH ${BASE},
    d AS (
      SELECT campaign_id, sum(impressions)::int imp, sum(clicks)::int clk, sum(landing_page_sessions)::int ses,
             sum(registration_starts)::int rs, sum(marketing_spend_inr)::int spend,
             COALESCE(sum(marketing_spend_inr) FILTER (WHERE activity_date >= $2::date), 0)::int spend14
      FROM v_daily WHERE activity_date < $1::date GROUP BY campaign_id
    ),
    i AS (SELECT first_campaign_id AS campaign_id, count(*)::int n FROM ext GROUP BY 1),
    r AS (
      SELECT campaign_id, count(DISTINCT person_id)::int reg,
        count(DISTINCT person_id) FILTER (WHERE status='confirmed')::int conf,
        count(DISTINCT person_id) FILTER (WHERE status='cancelled')::int canc,
        count(DISTINCT person_id) FILTER (WHERE status='waitlisted')::int wait,
        count(DISTINCT person_id) FILTER (WHERE registered_at >= $2::timestamp)::int reg14
      FROM reg_status GROUP BY campaign_id
    ),
    v AS (
      SELECT p.first_campaign_id AS campaign_id, count(*)::int n
      FROM visitors x JOIN v_people p USING (person_id) GROUP BY 1
    )
    SELECT c.campaign_id, c.campaign_name, c.channel, c.owner_name, c.status, c.planned_budget_inr,
      c.scale_cpr_inr, c.stop_cpr_inr,
      COALESCE(d.imp,0) imp, COALESCE(d.clk,0) clk, COALESCE(d.ses,0) ses, COALESCE(d.rs,0) rs,
      COALESCE(d.spend,0) spend, COALESCE(d.spend14,0) spend14,
      COALESCE(i.n,0) ident, COALESCE(r.reg,0) reg, COALESCE(r.conf,0) conf, COALESCE(r.canc,0) canc,
      COALESCE(r.wait,0) wait, COALESCE(r.reg14,0) reg14, COALESCE(v.n,0) vis
    FROM campaigns c
    LEFT JOIN d USING (campaign_id) LEFT JOIN i USING (campaign_id)
    LEFT JOIN r USING (campaign_id) LEFT JOIN v USING (campaign_id)
    ORDER BY c.campaign_id`,
    [cut, winStart],
  );
  const totSpend = rows.reduce((s, x) => s + x.spend, 0);
  const totReg = rows.reduce((s, x) => s + x.reg, 0);
  const ev = (await q(`SELECT event_starts_at::text FROM event LIMIT 1`))[0];
  const preEvent = asOf < ev.event_starts_at.slice(0, 10);
  return rows.map((x) => {
    const cpr14 = money(x.spend14, x.reg14);
    let signal: CampaignRow["signal"];
    let reason: string;
    if (x.status !== "active") {
      signal = "Paused";
      reason = `Campaign status is ${x.status}.`;
    } else if (x.reg14 === 0 && x.spend14 <= 0) {
      signal = "No recent activity";
      reason = "No spend and no registrations in the last 14 days.";
    } else if (x.reg14 === 0) {
      signal = "Stop";
      reason = `₹${x.spend14} spent in the last 14 days with no registrations.`;
    } else if (x.spend14 <= 0) {
      signal = "Scale";
      reason = `${x.reg14} registrations in the last 14 days at no net spend.`;
    } else if (x.scale_cpr_inr != null && cpr14! <= x.scale_cpr_inr) {
      signal = "Scale";
      reason = `Last-14-day cost per registration ₹${cpr14} is at or below the scale line ₹${x.scale_cpr_inr}.`;
    } else if (x.stop_cpr_inr != null && cpr14! > x.stop_cpr_inr) {
      signal = "Stop";
      reason = `Last-14-day cost per registration ₹${cpr14} is above the stop line ₹${x.stop_cpr_inr}.`;
    } else {
      signal = "Change";
      reason = `Last-14-day cost per registration ₹${cpr14} is between the scale (₹${x.scale_cpr_inr}) and stop (₹${x.stop_cpr_inr}) lines.`;
    }
    return {
      campaign_id: x.campaign_id,
      campaign_name: x.campaign_name,
      channel: x.channel,
      owner_name: x.owner_name,
      status: x.status,
      planned_budget_inr: x.planned_budget_inr,
      impressions: x.imp,
      clicks: x.clk,
      landing_page_sessions: x.ses,
      anonymous_registration_starts: x.rs,
      spend_inr: x.spend,
      identified: x.ident,
      registered: x.reg,
      confirmed: x.conf,
      cancelled: x.canc,
      waitlisted: x.wait,
      visitors: x.vis,
      identified_to_registered_pct: pct(x.reg, x.ident),
      showup_pct: preEvent ? null : pct(x.vis, x.reg),
      cost_per_identified_inr: money(x.spend, x.ident),
      cost_per_registration_inr: money(x.spend, x.reg),
      cost_per_visitor_inr: preEvent ? null : money(x.spend, x.vis),
      share_of_spend_pct: pct(x.spend, totSpend),
      share_of_registrations_pct: pct(x.reg, totReg),
      budget_used_pct: x.planned_budget_inr ? pct(x.spend, x.planned_budget_inr) : null,
      last14_registrations: x.reg14,
      last14_spend_inr: x.spend14,
      last14_cost_per_registration_inr: cpr14,
      scale_cpr_inr: x.scale_cpr_inr,
      stop_cpr_inr: x.stop_cpr_inr,
      signal,
      signal_reason: reason,
    };
  });
}

/** Weekly series (weeks start Monday). Optional campaign filter. */
export async function weekly(asOf: string, campaignId?: string | null) {
  const cut = cutoffOf(asOf);
  const params: unknown[] = [cut];
  let fr = "", fd = "", fi = "", fv = "";
  if (campaignId) {
    params.push(campaignId);
    fr = `AND campaign_id = $2`;
    fd = `AND campaign_id = $2`;
    fi = `AND first_campaign_id = $2`;
    fv = `AND p.first_campaign_id = $2`;
  }
  const rows = await q(
    `WITH ${BASE},
    w_reg AS (SELECT date_trunc('week', registered_at)::date wk, count(DISTINCT person_id)::int n FROM reg_status WHERE true ${fr} GROUP BY 1),
    w_spend AS (SELECT date_trunc('week', activity_date)::date wk, sum(marketing_spend_inr)::int n FROM v_daily WHERE activity_date < $1::date ${fd} GROUP BY 1),
    w_id AS (SELECT date_trunc('week', first_seen_at)::date wk, count(*)::int n FROM ext WHERE true ${fi} GROUP BY 1),
    first_visit AS (
      SELECT c.person_id, min(c.occurred_at) t FROM v_checkins c
      JOIN visitors USING (person_id) WHERE c.result='admitted' AND c.verification='verified' AND c.occurred_at < $1 GROUP BY 1
    ),
    w_vis AS (SELECT date_trunc('week', f.t)::date wk, count(*)::int n FROM first_visit f JOIN v_people p USING (person_id) WHERE true ${fv} GROUP BY 1),
    wk AS (SELECT wk FROM w_reg UNION SELECT wk FROM w_spend UNION SELECT wk FROM w_id UNION SELECT wk FROM w_vis)
    SELECT wk::text AS week_start, COALESCE(w_id.n,0) identified, COALESCE(w_reg.n,0) registrations,
           COALESCE(w_spend.n,0) spend_inr, COALESCE(w_vis.n,0) visitors
    FROM wk LEFT JOIN w_reg USING (wk) LEFT JOIN w_spend USING (wk) LEFT JOIN w_id USING (wk) LEFT JOIN w_vis USING (wk)
    ORDER BY wk`,
    params,
  );
  return rows.map((r: any) => ({ week_start: r.week_start as string, identified: r.identified as number, registrations: r.registrations as number, spend_inr: r.spend_inr as number, visitors: r.visitors as number, cost_per_registration_inr: money(r.spend_inr, r.registrations) }));
}

/** Registration status counts and engagement event counts, optionally for one campaign. */
export async function engagement(asOf: string, campaignId?: string | null) {
  const cut = cutoffOf(asOf);
  const params: unknown[] = [cut];
  let f = "";
  if (campaignId) {
    params.push(campaignId);
    f = `AND i.campaign_id = $2`;
  }
  const events = await q(
    `SELECT i.event_type, count(*)::int AS events, count(DISTINCT i.person_id)::int AS people
     FROM v_interactions i JOIN v_people p ON p.person_id = i.person_id AND p.person_type='external'
     WHERE i.occurred_at < $1 ${f} GROUP BY 1 ORDER BY 2 DESC`,
    params,
  );
  return { as_of: asOf, campaign_id: campaignId || "all", interaction_events: events };
}

/** Show-up of confirmed registrants split by whether they had a given engagement before the event. */
export async function showupByEngagement(asOf: string) {
  const cut = cutoffOf(asOf);
  const rows = await q(
    `WITH ${BASE},
    conf AS (SELECT DISTINCT person_id FROM reg_status WHERE status='confirmed'),
    ev AS (SELECT DISTINCT person_id, event_type FROM v_interactions WHERE occurred_at < $1)
    SELECT t.event_type,
      count(*) FILTER (WHERE has)::int AS confirmed_with,
      count(*) FILTER (WHERE has AND vis)::int AS attended_with,
      count(*) FILTER (WHERE NOT has)::int AS confirmed_without,
      count(*) FILTER (WHERE NOT has AND vis)::int AS attended_without
    FROM (SELECT DISTINCT event_type FROM ev) t
    CROSS JOIN LATERAL (
      SELECT c.person_id,
        EXISTS (SELECT 1 FROM ev e WHERE e.person_id=c.person_id AND e.event_type=t.event_type) AS has,
        EXISTS (SELECT 1 FROM visitors v WHERE v.person_id=c.person_id) AS vis
      FROM conf c
    ) x GROUP BY 1 ORDER BY 1`,
    [cut],
  );
  return rows.map((r) => ({
    ...r,
    showup_with_pct: pct(r.attended_with, r.confirmed_with),
    showup_without_pct: pct(r.attended_without, r.confirmed_without),
  }));
}

export interface Settings {
  assumed_showup: number;
  assumed_walkins: number;
}

export async function getSettings(): Promise<Settings> {
  const rows = await q<{ key: string; value: string }>(`SELECT key, value FROM settings`);
  const m = new Map(rows.map((r) => [r.key, r.value]));
  return {
    assumed_showup: Number(m.get("assumed_showup") ?? 0.75),
    assumed_walkins: Number(m.get("assumed_walkins") ?? 100),
  };
}
