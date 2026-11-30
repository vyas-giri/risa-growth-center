"use client";
import { useEffect, useState } from "react";
import { api, jsonInit, inr, num } from "./api";

export default function DataPanel({ campaigns, asOf, onChanged }: { campaigns: any[]; asOf: string; onChanged: () => void }) {
  const [spend, setSpend] = useState<any[]>([]);
  const [targets, setTargets] = useState<any[]>([]);
  const [changes, setChanges] = useState<any[]>([]);
  const [settings, setSettings] = useState<any>({ assumed_showup: 0.75, assumed_walkins: 100 });
  const [msg, setMsg] = useState("");
  const [s, setS] = useState({ campaign_id: campaigns[0]?.campaign_id ?? "", activity_date: asOf, marketing_spend_inr: "", note: "" });
  const [t, setT] = useState({ effective_at: asOf, identified_external_people_goal: "", registration_goal: "", unique_external_visitors_goal: "", marketing_budget_inr: "", target_version: "" });

  async function load() {
    const [a, b, c, d] = await Promise.all([api("/api/spend"), api("/api/targets"), api("/api/changes"), api("/api/settings")]);
    setSpend(a); setTargets(b); setChanges(c); setSettings(d);
  }
  useEffect(() => { load().catch((e) => setMsg(e.message)); }, []);

  async function run(fn: () => Promise<any>, ok: string) {
    setMsg("");
    try { await fn(); setMsg(ok); await load(); onChanged(); } catch (e: any) { setMsg(e.message); }
  }

  return (
    <div className="grid" style={{ gap: 16 }}>
      {msg && <div className="card">{msg}</div>}
      <div className="grid two">
        <div className="card">
          <h2>Add a spend entry or correction</h2>
          <div className="form">
            <label>Campaign<select value={s.campaign_id} onChange={(e) => setS({ ...s, campaign_id: e.target.value })}>
              {campaigns.map((c) => <option key={c.campaign_id} value={c.campaign_id}>{c.campaign_name}</option>)}
            </select></label>
            <label>Date<input type="date" value={s.activity_date} onChange={(e) => setS({ ...s, activity_date: e.target.value })} /></label>
            <label>Net spend ₹ (negative = credit)<input type="number" value={s.marketing_spend_inr} onChange={(e) => setS({ ...s, marketing_spend_inr: e.target.value })} /></label>
            <label>Note<input value={s.note} onChange={(e) => setS({ ...s, note: e.target.value })} /></label>
            <button className="primary" disabled={!s.marketing_spend_inr} onClick={() => run(() => api("/api/spend", jsonInit("POST", {
              campaign_id: s.campaign_id, activity_date: s.activity_date, marketing_spend_inr: Number(s.marketing_spend_inr), ...(s.note ? { note: s.note } : {}),
            })), "Spend entry saved.")}>Add</button>
          </div>
          <table style={{ marginTop: 10 }}>
            <thead><tr><th>Date</th><th>Campaign</th><th className="n">₹</th><th></th></tr></thead>
            <tbody>
              {spend.map((r) => (
                <tr key={r.row_id}><td>{r.activity_date}</td><td>{r.campaign_name}</td><td className="n">{inr(r.marketing_spend_inr)}</td>
                  <td><button className="ghost" onClick={() => run(() => api(`/api/spend/${r.row_id}`, { method: "DELETE" }), "Entry removed.")}>Remove</button></td></tr>
              ))}
              {!spend.length && <tr><td colSpan={4} className="muted">No manual entries yet.</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="card">
          <h2>Targets and budget versions</h2>
          <table>
            <thead><tr><th>From</th><th>Version</th><th className="n">Identified</th><th className="n">Regs</th><th className="n">Visitors</th><th className="n">Budget</th></tr></thead>
            <tbody>{targets.map((r) => (
              <tr key={r.row_id}><td>{r.effective_at.slice(0, 10)}</td><td>{r.target_version}</td><td className="n">{num(r.identified_external_people_goal)}</td>
                <td className="n">{num(r.registration_goal)}</td><td className="n">{num(r.unique_external_visitors_goal)}</td><td className="n">{inr(r.marketing_budget_inr)}</td></tr>
            ))}</tbody>
          </table>
          <div className="form" style={{ marginTop: 10 }}>
            <label>Effective from<input type="date" value={t.effective_at} onChange={(e) => setT({ ...t, effective_at: e.target.value })} /></label>
            <label>Version name<input value={t.target_version} onChange={(e) => setT({ ...t, target_version: e.target.value })} /></label>
            <label>Identified goal<input type="number" value={t.identified_external_people_goal} onChange={(e) => setT({ ...t, identified_external_people_goal: e.target.value })} /></label>
            <label>Registration goal<input type="number" value={t.registration_goal} onChange={(e) => setT({ ...t, registration_goal: e.target.value })} /></label>
            <label>Visitor goal<input type="number" value={t.unique_external_visitors_goal} onChange={(e) => setT({ ...t, unique_external_visitors_goal: e.target.value })} /></label>
            <label>Budget ₹<input type="number" value={t.marketing_budget_inr} onChange={(e) => setT({ ...t, marketing_budget_inr: e.target.value })} /></label>
            <button className="primary" disabled={!t.target_version} onClick={() => run(() => api("/api/targets", jsonInit("POST", {
              effective_at: t.effective_at, target_version: t.target_version,
              identified_external_people_goal: Number(t.identified_external_people_goal), registration_goal: Number(t.registration_goal),
              unique_external_visitors_goal: Number(t.unique_external_visitors_goal), marketing_budget_inr: Number(t.marketing_budget_inr),
            })), "New target version saved.")}>Add version</button>
          </div>
        </div>
      </div>

      <div className="grid two">
        <div className="card">
          <h2>Projection assumptions</h2>
          <div className="form">
            <label>Assumed show-up rate (0–1)<input type="number" step="0.01" value={settings.assumed_showup} onChange={(e) => setSettings({ ...settings, assumed_showup: e.target.value })} /></label>
            <label>Assumed walk-ins<input type="number" value={settings.assumed_walkins} onChange={(e) => setSettings({ ...settings, assumed_walkins: e.target.value })} /></label>
            <button className="primary" onClick={() => run(() => api("/api/settings", jsonInit("POST", { assumed_showup: Number(settings.assumed_showup), assumed_walkins: Number(settings.assumed_walkins) })), "Assumptions saved.")}>Save</button>
          </div>
          <div className="muted" style={{ marginTop: 6 }}>Used only for pre-event projections, which are always labelled as assumptions.</div>
        </div>
        <div className="card">
          <h2>Replace the dataset</h2>
          <div className="muted">Upload a workbook with the same sheets as the attendee dataset (e.g. with changed records). Tasks are kept.</div>
          <div className="row" style={{ marginTop: 8 }}>
            <input type="file" accept=".xlsx" onChange={(e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              const fd = new FormData();
              fd.append("file", f);
              run(() => api("/api/upload", { method: "POST", body: fd }), `Loaded ${f.name}.`);
            }} />
            <button onClick={() => { if (confirm("Reload the original 2025 dataset? Manual spend entries and target versions are replaced; tasks are kept.")) run(() => api("/api/reset", { method: "POST" }), "Original dataset reloaded."); }}>Reload original data</button>
          </div>
        </div>
      </div>

      <div className="card scroll">
        <h2>Change log</h2>
        <table>
          <thead><tr><th>When (UTC)</th><th>Who</th><th>Action</th><th>Details</th></tr></thead>
          <tbody>{changes.map((c) => (
            <tr key={c.id}><td>{c.at.slice(0, 19)}</td><td>{c.actor}</td><td>{c.action}</td><td className="muted" style={{ maxWidth: 520, overflowWrap: "anywhere" }}>{c.details}</td></tr>
          ))}</tbody>
        </table>
      </div>
    </div>
  );
}
