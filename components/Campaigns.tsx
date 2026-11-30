"use client";
import { useEffect, useState } from "react";
import { Bar, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { api, jsonInit, inr, num, pc } from "./api";
import { SignalBadge } from "./Overview";

function EditRow({ c, onSaved }: { c: any; onSaved: () => void }) {
  const [f, setF] = useState({
    status: c.status, owner_name: c.owner_name ?? "", planned_budget_inr: c.planned_budget_inr ?? 0,
    scale_cpr_inr: c.scale_cpr_inr ?? 0, stop_cpr_inr: c.stop_cpr_inr ?? 0,
  });
  const [msg, setMsg] = useState("");
  async function save() {
    try {
      await api(`/api/campaigns/${c.campaign_id}`, jsonInit("PATCH", {
        status: f.status, owner_name: f.owner_name, planned_budget_inr: Number(f.planned_budget_inr),
        scale_cpr_inr: Number(f.scale_cpr_inr), stop_cpr_inr: Number(f.stop_cpr_inr),
      }));
      setMsg("Saved");
      onSaved();
    } catch (e: any) { setMsg(e.message); }
  }
  return (
    <div className="form">
      <label>Status<select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}><option>active</option><option>paused</option><option>stopped</option></select></label>
      <label>Owner<input value={f.owner_name} onChange={(e) => setF({ ...f, owner_name: e.target.value })} /></label>
      <label>Planned budget ₹<input type="number" value={f.planned_budget_inr} onChange={(e) => setF({ ...f, planned_budget_inr: e.target.value as any })} /></label>
      <label>Scale line ₹/reg<input type="number" value={f.scale_cpr_inr} onChange={(e) => setF({ ...f, scale_cpr_inr: e.target.value as any })} /></label>
      <label>Stop line ₹/reg<input type="number" value={f.stop_cpr_inr} onChange={(e) => setF({ ...f, stop_cpr_inr: e.target.value as any })} /></label>
      <div className="row"><button className="primary" onClick={save}>Save</button><span className="muted">{msg}</span></div>
    </div>
  );
}

export default function Campaigns({ data, asOf, onChanged }: { data: any; asOf: string; onChanged: () => void }) {
  const [sel, setSel] = useState<string>(data.campaigns[0]?.campaign_id);
  const [weeks, setWeeks] = useState<any[]>([]);
  const c = data.campaigns.find((x: any) => x.campaign_id === sel);

  useEffect(() => {
    if (!sel) return;
    api(`/api/dashboard?as_of=${asOf}&campaign_id=${sel}`).then((d) => setWeeks(d.weekly)).catch(() => setWeeks([]));
  }, [sel, asOf, data]);

  const totalPlanned = data.campaigns.reduce((s: number, x: any) => s + (x.planned_budget_inr || 0), 0);
  const scale = data.campaigns.filter((x: any) => x.signal === "Scale");
  const stop = data.campaigns.filter((x: any) => x.signal === "Stop");
  const freeable = stop.reduce((s: number, x: any) => s + Math.max(0, (x.planned_budget_inr || 0) - x.spend_inr), 0);

  return (
    <div className="grid" style={{ gap: 16 }}>
      <div className="card scroll">
        <h2>All campaigns as of {asOf}</h2>
        <table>
          <thead>
            <tr>
              <th>Campaign</th><th>Owner</th><th>Signal</th><th className="n">Spend</th><th className="n" title="Spend ÷ planned budget (the Part 1 allocation)">Spend vs plan</th>
              <th className="n">Identified</th><th className="n">Registered</th><th className="n">Confirmed</th><th className="n">Visitors</th>
              <th className="n">Id→Reg</th><th className="n">Show-up</th><th className="n">₹/reg</th><th className="n">₹/visitor</th><th className="n">Spend share</th><th className="n">Reg share</th>
            </tr>
          </thead>
          <tbody>
            {data.campaigns.map((x: any) => (
              <tr key={x.campaign_id} onClick={() => setSel(x.campaign_id)} style={{ cursor: "pointer", background: x.campaign_id === sel ? "#f6e3d8" : undefined }}>
                <td><b>{x.campaign_name}</b><div className="muted">{x.campaign_id} · {x.status}</div></td>
                <td>{x.owner_name}</td>
                <td><SignalBadge s={x.signal} /></td>
                <td className="n">{inr(x.spend_inr)}</td>
                <td className="n">{pc(x.budget_used_pct)}</td>
                <td className="n">{num(x.identified)}</td>
                <td className="n">{num(x.registered)}</td>
                <td className="n">{num(x.confirmed)}</td>
                <td className="n">{num(x.visitors)}</td>
                <td className="n">{pc(x.identified_to_registered_pct)}</td>
                <td className="n">{pc(x.showup_pct)}</td>
                <td className="n">{inr(x.cost_per_registration_inr)}</td>
                <td className="n">{inr(x.cost_per_visitor_inr)}</td>
                <td className="n">{pc(x.share_of_spend_pct)}</td>
                <td className="n">{pc(x.share_of_registrations_pct)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="muted" style={{ marginTop: 6 }}>Click a row to inspect and edit it. Planned budgets start as the Part 1 allocation, so on the 2025 replay “spend vs plan” shows how far 2025 spending departed from our plan. Identified people and visitors use first-touch attribution; registrations use the registration’s campaign. Impressions, clicks and sessions are anonymous counts and are not shown as people.</div>
      </div>

      {c && (
        <div className="grid two">
          <div className="card">
            <h2>{c.campaign_name}: weekly trend</h2>
            <ResponsiveContainer width="100%" height={240}>
              <ComposedChart data={weeks}>
                <CartesianGrid stroke="#eee" vertical={false} />
                <XAxis dataKey="week_start" tickFormatter={(d) => d.slice(5)} tick={{ fontSize: 11 }} />
                <YAxis yAxisId="l" tick={{ fontSize: 11 }} />
                <YAxis yAxisId="r" orientation="right" tick={{ fontSize: 11 }} tickFormatter={(v) => `₹${v}`} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar yAxisId="l" dataKey="registrations" name="Registrations" fill="#14213d" />
                <Line yAxisId="r" dataKey="cost_per_registration_inr" name="₹ per registration" stroke="#d2632a" strokeWidth={2} dot={false} connectNulls />
              </ComposedChart>
            </ResponsiveContainer>
            <div className="muted">{c.signal_reason} Last 14 days: {num(c.last14_registrations)} registrations for {inr(c.last14_spend_inr)}.</div>
          </div>
          <div className="card">
            <h2>Edit {c.campaign_name}</h2>
            <EditRow key={c.campaign_id + c.status + c.planned_budget_inr + c.scale_cpr_inr + c.stop_cpr_inr + c.owner_name} c={c} onSaved={onChanged} />
            <div className="muted" style={{ marginTop: 8 }}>Changes are saved to the database, logged, and update every chart and the copilot immediately.</div>
          </div>
        </div>
      )}

      <div className="card">
        <h2>Budget allocation decision</h2>
        <div className="muted">Planned budget across campaigns: {inr(totalPlanned)}.</div>
        <ul>
          <li>Scale candidates (at or under their scale line): {scale.length ? scale.map((x: any) => `${x.campaign_name} (${inr(x.last14_cost_per_registration_inr)}/reg)`).join(", ") : "none"}.</li>
          <li>Stop candidates (above their stop line): {stop.length ? stop.map((x: any) => `${x.campaign_name} (${inr(x.last14_cost_per_registration_inr)}/reg)`).join(", ") : "none"}.</li>
          <li>Unspent planned budget in stop candidates that could move: <b>{inr(freeable)}</b>.</li>
        </ul>
        <div className="muted">Use the edit panel to move planned budget, or ask the copilot to propose the move as a task.</div>
      </div>
    </div>
  );
}
