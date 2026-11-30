/** Writes: campaigns, tasks, spend entries, targets, settings. Every write is logged. */
import { z } from "zod";
import { q } from "./db";
import { refreshClean } from "./seed";

async function log(actor: string, action: string, details: unknown) {
  await q(`INSERT INTO change_log(actor, action, details) VALUES ($1,$2,$3)`, [actor, action, JSON.stringify(details)]);
}

export const CampaignPatch = z
  .object({
    status: z.enum(["active", "paused", "stopped"]).optional(),
    owner_name: z.string().min(1).max(80).optional(),
    planned_budget_inr: z.number().int().min(0).max(10_000_000).optional(),
    scale_cpr_inr: z.number().int().min(0).max(100_000).optional(),
    stop_cpr_inr: z.number().int().min(0).max(100_000).optional(),
    notes: z.string().max(1000).optional(),
  })
  .strict();

export async function updateCampaign(id: string, patch: z.infer<typeof CampaignPatch>, actor = "user") {
  const p = CampaignPatch.parse(patch);
  const keys = Object.keys(p) as (keyof typeof p)[];
  if (!keys.length) throw new Error("Nothing to update");
  const sets = keys.map((k, i) => `${k} = $${i + 2}`).join(", ");
  const rows = await q(`UPDATE campaigns SET ${sets} WHERE campaign_id = $1 RETURNING *`, [id, ...keys.map((k) => p[k])]);
  if (!rows.length) throw new Error(`No campaign ${id}`);
  await log(actor, "update_campaign", { campaign_id: id, ...p });
  return rows[0];
}

export const TaskInput = z
  .object({
    title: z.string().min(3).max(200),
    campaign_id: z.string().max(10).nullable().optional(),
    owner_name: z.string().max(80).nullable().optional(),
    due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    status: z.enum(["todo", "doing", "done"]).optional(),
    priority: z.enum(["high", "medium", "low"]).optional(),
    reason: z.string().max(1000).nullable().optional(),
    created_by: z.enum(["user", "copilot"]).optional(),
  })
  .strict();

export async function listTasks(filter: { status?: string; campaign_id?: string } = {}) {
  const where: string[] = [];
  const params: unknown[] = [];
  if (filter.status) { params.push(filter.status); where.push(`t.status = $${params.length}`); }
  if (filter.campaign_id) { params.push(filter.campaign_id); where.push(`t.campaign_id = $${params.length}`); }
  return q(
    `SELECT t.id, t.title, t.campaign_id, c.campaign_name, t.owner_name, t.due_date::text, t.status, t.priority, t.reason, t.created_by,
            t.created_at::text, t.updated_at::text
     FROM tasks t LEFT JOIN campaigns c USING (campaign_id)
     ${where.length ? "WHERE " + where.join(" AND ") : ""}
     ORDER BY CASE t.status WHEN 'doing' THEN 0 WHEN 'todo' THEN 1 ELSE 2 END, t.due_date NULLS LAST, t.id`,
    params,
  );
}

export async function createTask(input: z.infer<typeof TaskInput>, actor = "user") {
  const t = TaskInput.parse(input);
  if (t.campaign_id) {
    const c = await q(`SELECT 1 FROM campaigns WHERE campaign_id=$1`, [t.campaign_id]);
    if (!c.length) throw new Error(`No campaign ${t.campaign_id}`);
  }
  const [row] = await q(
    `INSERT INTO tasks(title, campaign_id, owner_name, due_date, status, priority, reason, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
    [t.title, t.campaign_id ?? null, t.owner_name ?? null, t.due_date ?? null, t.status ?? "todo", t.priority ?? "medium", t.reason ?? null, t.created_by ?? "user"],
  );
  await log(actor, "create_task", { id: row.id, ...t });
  return row;
}

export async function updateTask(id: number, patch: Partial<z.infer<typeof TaskInput>>, actor = "user") {
  const p = TaskInput.partial().parse(patch);
  const keys = Object.keys(p) as (keyof typeof p)[];
  if (!keys.length) throw new Error("Nothing to update");
  const sets = keys.map((k, i) => `${k} = $${i + 2}`).join(", ");
  const rows = await q(`UPDATE tasks SET ${sets}, updated_at = now() WHERE id = $1 RETURNING id`, [id, ...keys.map((k) => p[k])]);
  if (!rows.length) throw new Error(`No task ${id}`);
  await log(actor, "update_task", { id, ...p });
  return rows[0];
}

export async function deleteTask(id: number, actor = "user") {
  await q(`DELETE FROM tasks WHERE id = $1`, [id]);
  await log(actor, "delete_task", { id });
}

export const SpendInput = z
  .object({
    campaign_id: z.string().min(1).max(10),
    activity_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    marketing_spend_inr: z.number().int().min(-10_000_000).max(10_000_000),
    impressions: z.number().int().min(0).optional(),
    clicks: z.number().int().min(0).optional(),
    landing_page_sessions: z.number().int().min(0).optional(),
    registration_starts: z.number().int().min(0).optional(),
    note: z.string().max(200).optional(),
  })
  .strict();

/** Adds a manual ledger row (e.g. a correction or a new day's spend). It flows into every metric. */
export async function addSpend(input: z.infer<typeof SpendInput>, actor = "user") {
  const s = SpendInput.parse(input);
  const [c] = await q(`SELECT campaign_name, owner_id, owner_name FROM campaigns WHERE campaign_id=$1`, [s.campaign_id]);
  if (!c) throw new Error(`No campaign ${s.campaign_id}`);
  const id = `MAN-${s.campaign_id}-${Date.now()}`;
  await q(
    `INSERT INTO daily_marketing(activity_id, campaign_id, campaign_name, owner_id, owner_name, activity_date, impressions, clicks,
       reported_reach, landing_page_sessions, registration_starts, marketing_spend_inr, platform, source)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,0,$9,$10,$11,$12,'manual')`,
    [id, s.campaign_id, c.campaign_name, c.owner_id, c.owner_name, s.activity_date, s.impressions ?? 0, s.clicks ?? 0,
     s.landing_page_sessions ?? 0, s.registration_starts ?? 0, s.marketing_spend_inr, s.note ? `manual: ${s.note}` : "manual entry"],
  );
  await refreshClean(["v_daily"]);
  await log(actor, "add_spend", { activity_id: id, ...s });
  return { activity_id: id };
}

export async function listManualSpend() {
  return q(`SELECT row_id, activity_id, campaign_id, campaign_name, activity_date::text, marketing_spend_inr, platform
            FROM daily_marketing WHERE source='manual' ORDER BY row_id DESC LIMIT 50`);
}

export async function deleteManualSpend(rowId: number, actor = "user") {
  await q(`DELETE FROM daily_marketing WHERE row_id=$1 AND source='manual'`, [rowId]);
  await refreshClean(["v_daily"]);
  await log(actor, "delete_spend", { row_id: rowId });
}

export const TargetInput = z
  .object({
    effective_at: z.string().regex(/^\d{4}-\d{2}-\d{2}( \d{2}:\d{2}(:\d{2})?)?$/),
    identified_external_people_goal: z.number().int().min(0),
    registration_goal: z.number().int().min(0),
    unique_external_visitors_goal: z.number().int().min(0),
    marketing_budget_inr: z.number().int().min(0),
    target_version: z.string().min(1).max(80),
  })
  .strict();

export async function addTargetVersion(input: z.infer<typeof TargetInput>, actor = "user") {
  const t = TargetInput.parse(input);
  await q(
    `INSERT INTO targets(effective_at, identified_external_people_goal, registration_goal, unique_external_visitors_goal, marketing_budget_inr, target_version, source)
     VALUES ($1,$2,$3,$4,$5,$6,'manual')`,
    [t.effective_at.length === 10 ? t.effective_at + " 00:00:00" : t.effective_at, t.identified_external_people_goal, t.registration_goal,
     t.unique_external_visitors_goal, t.marketing_budget_inr, t.target_version],
  );
  await log(actor, "add_target_version", t);
}

export async function listTargets() {
  return q(`SELECT row_id, effective_at::text, identified_external_people_goal, registration_goal, unique_external_visitors_goal,
                   marketing_budget_inr, target_version, source FROM targets ORDER BY effective_at, row_id`);
}

export const SettingsInput = z
  .object({ assumed_showup: z.number().min(0).max(1).optional(), assumed_walkins: z.number().int().min(0).max(100000).optional() })
  .strict();

export async function saveSettings(input: z.infer<typeof SettingsInput>, actor = "user") {
  const s = SettingsInput.parse(input);
  for (const [k, v] of Object.entries(s)) {
    await q(`INSERT INTO settings(key, value) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`, [k, String(v)]);
  }
  await log(actor, "save_settings", s);
}

export async function recentChanges(limit = 20) {
  return q(`SELECT id, at::text, actor, action, details FROM change_log ORDER BY id DESC LIMIT $1`, [limit]);
}
