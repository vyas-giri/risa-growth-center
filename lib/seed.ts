/**
 * Load the attendee workbook into the raw tables. Rows are inserted as they are
 * (duplicates included); the v_* views deduplicate.
 */
import fs from "fs";
import path from "path";
import * as XLSX from "xlsx";
import { exec, q } from "./db";

const SCHEMA = fs.readFileSync(path.join(process.cwd(), "lib", "schema.sql"), "utf8");
export const DEFAULT_XLSX = path.join(process.cwd(), "data", "attendee-2025.xlsx");

/** Plan defaults from the Part 1 strategy (base case). Thresholds = trailing cost per registration. */
const PLAN: Record<string, { budget: number; scale: number; stop: number }> = {
  "College Partnerships": { budget: 60000, scale: 70, stop: 150 },
  "Campus Ambassadors": { budget: 60000, scale: 80, stop: 130 },
  "Student Referrals": { budget: 35000, scale: 60, stop: 100 },
  "Community Groups": { budget: 20000, scale: 80, stop: 150 },
  "Organic Search": { budget: 15000, scale: 80, stop: 150 },
  "Paid Social": { budget: 45000, scale: 130, stop: 250 },
  "Creator Partners": { budget: 15000, scale: 130, stop: 250 },
};

const SHEETS: Record<string, { table: string; cols: string[] }> = {
  Event: { table: "event", cols: ["event_name", "history_start", "history_end", "event_starts_at", "event_ends_at", "timezone", "currency"] },
  Targets: { table: "targets", cols: ["effective_at", "identified_external_people_goal", "registration_goal", "unique_external_visitors_goal", "marketing_budget_inr", "target_version"] },
  Campaigns: { table: "campaigns", cols: ["campaign_id", "campaign_name", "channel", "target_audience", "objective", "owner_id", "owner_name", "created_at", "planned_start_at", "planned_end_at"] },
  "Daily Marketing": { table: "daily_marketing", cols: ["activity_id", "campaign_id", "campaign_name", "owner_id", "owner_name", "activity_date", "impressions", "clicks", "reported_reach", "landing_page_sessions", "registration_starts", "marketing_spend_inr", "platform"] },
  People: { table: "people", cols: ["person_id", "person_name", "person_type", "first_seen_at", "first_touch_source", "first_campaign_id", "first_campaign_name", "owner_id", "owner_name"] },
  "Interest and Engagement": { table: "interactions", cols: ["interaction_id", "person_id", "person_name", "campaign_id", "campaign_name", "owner_id", "owner_name", "occurred_at", "event_type", "detail"] },
  Registrations: { table: "registrations", cols: ["registration_id", "person_id", "person_name", "campaign_id", "campaign_name", "owner_id", "owner_name", "registered_at"] },
  "Registration History": { table: "registration_history", cols: ["history_id", "registration_id", "person_id", "person_name", "campaign_id", "campaign_name", "owner_id", "owner_name", "effective_at", "status"] },
  "Check-ins": { table: "checkins", cols: ["event_id", "person_id", "person_name", "registration_id", "campaign_id", "campaign_name", "owner_id", "owner_name", "occurred_at", "result", "verification", "source"] },
};

const DATE_COLS = new Set([
  "history_start", "history_end", "event_starts_at", "event_ends_at", "effective_at", "created_at",
  "planned_start_at", "planned_end_at", "activity_date", "first_seen_at", "occurred_at", "registered_at",
]);

/** Excel serial (local wall time, Asia/Kolkata) -> 'YYYY-MM-DD HH:MM:SS' without any timezone shift. */
function serialToText(v: unknown): string | null {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "number") {
    const ms = Math.round((v - 25569) * 86400 * 1000);
    return new Date(ms).toISOString().slice(0, 19).replace("T", " ");
  }
  const s = String(v).trim();
  // ISO text such as 2025-04-12T10:00:00+05:30: keep the wall time, drop the offset
  const m = s.match(/^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}(?::\d{2})?))?/);
  if (!m) return null;
  return m[2] ? `${m[1]} ${m[2].length === 5 ? m[2] + ":00" : m[2]}` : `${m[1]} 00:00:00`;
}

export interface SeedReport {
  [table: string]: number;
}

export function parseWorkbook(buf: Buffer) {
  const wb = XLSX.read(buf, { type: "buffer", cellDates: false });
  const out: Record<string, Record<string, unknown>[]> = {};
  for (const [sheet, spec] of Object.entries(SHEETS)) {
    const ws = wb.Sheets[sheet];
    if (!ws) throw new Error(`Workbook is missing the "${sheet}" sheet`);
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { raw: true, defval: null });
    out[spec.table] = rows.map((r) => {
      const o: Record<string, unknown> = {};
      for (const c of spec.cols) {
        const v = r[c] ?? null;
        o[c] = DATE_COLS.has(c) ? serialToText(v) : typeof v === "boolean" ? String(v) : v;
      }
      return o;
    });
  }
  return out;
}

async function insertRows(table: string, cols: string[], rows: Record<string, unknown>[]) {
  const BATCH = 400;
  for (let i = 0; i < rows.length; i += BATCH) {
    const chunk = rows.slice(i, i + BATCH);
    const params: unknown[] = [];
    const values = chunk
      .map((r) => `(${cols.map((c) => { params.push(r[c]); return `$${params.length}`; }).join(",")})`)
      .join(",");
    await q(`INSERT INTO ${table} (${cols.join(",")}) VALUES ${values}`, params);
  }
}

export async function ensureSchema() {
  await exec(SCHEMA);
}

/** Rebuild the deduplicated copies after any change to the raw source tables. */
export async function refreshClean(which: string[] = ["v_daily", "v_people", "v_interactions", "v_registrations", "v_history", "v_checkins"]) {
  for (const v of which) await exec(`REFRESH MATERIALIZED VIEW ${v}`);
  await exec(`ANALYZE`);
}

/** Replace all source data with the given workbook. Tasks and settings are kept. */
export async function loadWorkbook(buf: Buffer, actor = "system"): Promise<SeedReport> {
  const data = parseWorkbook(buf);
  await ensureSchema();
  await exec(`TRUNCATE event, targets, campaigns, daily_marketing, people, interactions, registrations, registration_history, checkins RESTART IDENTITY`);
  const report: SeedReport = {};
  for (const spec of Object.values(SHEETS)) {
    await insertRows(spec.table, spec.cols, data[spec.table]);
    report[spec.table] = data[spec.table].length;
  }
  await refreshClean();
  for (const [name, p] of Object.entries(PLAN)) {
    await q(`UPDATE campaigns SET planned_budget_inr=$2, scale_cpr_inr=$3, stop_cpr_inr=$4 WHERE campaign_name=$1`, [name, p.budget, p.scale, p.stop]);
  }
  await q(`INSERT INTO change_log(actor, action, details) VALUES ($1,'load_workbook',$2)`, [actor, JSON.stringify(report)]);
  return report;
}

const g = globalThis as unknown as { __seeding?: Promise<void> };

/** Create the schema and load the bundled 2025 workbook the first time the app runs. */
export async function ensureSeeded() {
  if (!g.__seeding) {
    g.__seeding = (async () => {
      await ensureSchema();
      const r = await q<{ n: number }>(`SELECT count(*)::int AS n FROM event`);
      if (r[0].n === 0) {
        await loadWorkbook(fs.readFileSync(DEFAULT_XLSX), "system");
        await seedStarterTasks();
      }
    })().catch((e) => {
      g.__seeding = undefined;
      throw e;
    });
  }
  return g.__seeding;
}

async function seedStarterTasks() {
  const n = await q<{ n: number }>(`SELECT count(*)::int AS n FROM tasks`);
  if (n[0].n > 0) return;
  const starter: [string, string | null, string, string, string, string][] = [
    ["Sign 10 pilot college clubs for group registration", "C04", "Kabir Rao", "2025-02-07", "doing", "high"],
    ["Launch referral links for every registrant", "C05", "Ananya Das", "2025-02-10", "todo", "high"],
    ["Switch ambassador payout to per verified attendee", "C01", "Meera Iyer", "2025-02-03", "todo", "medium"],
    ["Set up WhatsApp reconfirmation flow (T-10)", null, "Arjun Verma", "2025-04-01", "todo", "medium"],
  ];
  const owners = await q<{ campaign_id: string; owner_name: string }>(`SELECT campaign_id, owner_name FROM campaigns`);
  const ownerOf = new Map(owners.map((o) => [o.campaign_id, o.owner_name]));
  for (const [title, cid, owner, due, status, prio] of starter) {
    await q(
      `INSERT INTO tasks(title, campaign_id, owner_name, due_date, status, priority, reason, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,'user')`,
      [title, cid, (cid && ownerOf.get(cid)) || owner, due, status, prio, "From the Part 1 growth plan"],
    );
  }
}
