"use client";
import { useState } from "react";
import { api, jsonInit } from "./api";

const COLS = [
  ["todo", "To do"],
  ["doing", "In progress"],
  ["done", "Done"],
] as const;

export default function Tasks({ tasks, campaigns, onChanged }: { tasks: any[]; campaigns: any[]; onChanged: () => void }) {
  const [f, setF] = useState({ title: "", campaign_id: "", owner_name: "", due_date: "", priority: "medium" });
  const [err, setErr] = useState("");

  async function add() {
    setErr("");
    try {
      await api("/api/tasks", jsonInit("POST", {
        title: f.title, campaign_id: f.campaign_id || null, owner_name: f.owner_name || null,
        due_date: f.due_date || null, priority: f.priority,
      }));
      setF({ ...f, title: "" });
      onChanged();
    } catch (e: any) { setErr(e.message); }
  }
  async function patch(id: number, body: any) {
    try { await api(`/api/tasks/${id}`, jsonInit("PATCH", body)); onChanged(); } catch (e: any) { setErr(e.message); }
  }
  async function del(id: number) {
    try { await api(`/api/tasks/${id}`, { method: "DELETE" }); onChanged(); } catch (e: any) { setErr(e.message); }
  }

  return (
    <div className="grid" style={{ gap: 16 }}>
      <div className="card">
        <h2>New task</h2>
        <div className="form">
          <label style={{ gridColumn: "span 2" }}>Title<input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="e.g. Sign 5 more college clubs" /></label>
          <label>Campaign<select value={f.campaign_id} onChange={(e) => {
            const c = campaigns.find((x) => x.campaign_id === e.target.value);
            setF({ ...f, campaign_id: e.target.value, owner_name: c?.owner_name ?? f.owner_name });
          }}>
            <option value="">— none —</option>
            {campaigns.map((c) => <option key={c.campaign_id} value={c.campaign_id}>{c.campaign_name}</option>)}
          </select></label>
          <label>Owner<input value={f.owner_name} onChange={(e) => setF({ ...f, owner_name: e.target.value })} /></label>
          <label>Due<input type="date" value={f.due_date} onChange={(e) => setF({ ...f, due_date: e.target.value })} /></label>
          <label>Priority<select value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value })}><option>high</option><option>medium</option><option>low</option></select></label>
          <button className="primary" onClick={add} disabled={f.title.trim().length < 3}>Add task</button>
        </div>
        {err && <div className="err">{err}</div>}
      </div>
      <div className="kanban">
        {COLS.map(([key, label]) => (
          <div key={key}>
            <h2>{label} ({tasks.filter((t) => t.status === key).length})</h2>
            {tasks.filter((t) => t.status === key).map((t) => (
              <div className="task" key={t.id}>
                <div className="tt">{t.title}</div>
                <div className="muted">
                  {t.campaign_name || "All campaigns"} · {t.owner_name || "unassigned"}{t.due_date ? ` · due ${t.due_date}` : ""} · <span className={`prio-${t.priority}`}>{t.priority}</span>
                  {t.created_by === "copilot" && " · from copilot"}
                </div>
                {t.reason && <div className="muted" style={{ marginTop: 4 }}>Why: {t.reason}</div>}
                <div className="row" style={{ marginTop: 6 }}>
                  <select value={t.status} onChange={(e) => patch(t.id, { status: e.target.value })}>
                    <option value="todo">To do</option><option value="doing">In progress</option><option value="done">Done</option>
                  </select>
                  <input type="date" value={t.due_date ?? ""} onChange={(e) => patch(t.id, { due_date: e.target.value || null })} />
                  <button className="ghost" onClick={() => del(t.id)}>Delete</button>
                </div>
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
