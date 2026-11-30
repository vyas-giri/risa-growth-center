"use client";
import { Bar, BarChart, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis, LabelList } from "recharts";
import { inr, num, pc, api, jsonInit } from "./api";
import { useState } from "react";

function Kpi({ label, value, goal, pct, meta }: { label: string; value: string; goal?: string; pct?: number | null; meta?: string }) {
  return (
    <div className="card kpi">
      <div className="label">{label}</div>
      <div className="value">{value}</div>
      {goal && <div className="meta">Goal {goal} · {pc(pct ?? null)}</div>}
      {meta && <div className="meta">{meta}</div>}
      {pct != null && <div className="bar"><div style={{ width: `${Math.min(100, pct)}%` }} /></div>}
    </div>
  );
}

export function SignalBadge({ s }: { s: string }) {
  return <span className={`badge b-${s.split(" ")[0]}`}>{s}</span>;
}

export default function Overview({ data, onChanged }: { data: any; onChanged: () => void }) {
  const ov = data.overview;
  const t = ov.targets;
  const [made, setMade] = useState<Record<number, string>>({});
  const funnel = [
    { stage: "Identified", value: ov.funnel.identified_external_people },
    { stage: "Registered", value: ov.funnel.registered_people },
    { stage: "Confirmed", value: ov.funnel.confirmed },
    { stage: "Verified visitors", value: ov.funnel.verified_visitors },
  ];
  const camps = [...data.campaigns].sort((a: any, b: any) => (a.cost_per_registration_inr ?? 1e9) - (b.cost_per_registration_inr ?? 1e9));

  async function makeTask(i: number, s: any) {
    try {
      await api("/api/tasks", jsonInit("POST", { title: s.title, campaign_id: s.campaign_id ?? null, priority: s.priority, reason: s.reason }));
      setMade((m) => ({ ...m, [i]: "Task created" }));
      onChanged();
    } catch (e: any) {
      setMade((m) => ({ ...m, [i]: e.message }));
    }
  }

  return (
    <div className="grid" style={{ gap: 16 }}>
      <div className="grid kpis">
        <Kpi label="Identified external people" value={num(ov.funnel.identified_external_people)} goal={t && num(t.identified_goal)} pct={t?.identified_vs_goal_pct} />
        <Kpi label="Registered people" value={num(ov.funnel.registered_people)} goal={t && num(t.registration_goal)} pct={t?.registrations_vs_goal_pct} />
        <Kpi label="Confirmed" value={num(ov.funnel.confirmed)} meta={`${num(ov.funnel.cancelled)} cancelled · ${num(ov.funnel.waitlisted)} waitlisted`} />
        <Kpi label="Verified visitors" value={num(ov.funnel.verified_visitors)} goal={t && num(t.visitors_goal)} pct={t?.visitors_vs_goal_pct} meta={ov.phase === "pre_event" ? "Event not started" : `${num(ov.funnel.walk_in_or_unregistered_visitors)} walk-ins`} />
        <Kpi label="Spend (net)" value={inr(ov.spend_inr)} goal={t && inr(t.budget_inr)} pct={t?.budget_used_pct} />
        <Kpi label="Cost per registration / visitor" value={inr(ov.cost_per_registration_inr)} meta={`Per visitor ${inr(ov.cost_per_visitor_inr)}`} />
      </div>

      {t && <div className="muted">Targets in force: <b>{t.version}</b> (from {t.effective_at.slice(0, 10)}).</div>}

      {ov.phase === "pre_event" && ov.projection?.projected_visitors != null && (
        <div className="card">
          <h2>Projected outcome at the event</h2>
          <div className="row" style={{ gap: 24 }}>
            <div><div className="muted">Projected registrations</div><div className="kpi"><div className="value">{num(ov.projection.projected_registrations)}</div></div></div>
            <div><div className="muted">Projected verified visitors</div><div className="kpi"><div className="value">{num(ov.projection.projected_visitors)}</div></div></div>
            <div><div className="muted">vs visitor goal</div><div className="kpi"><div className="value">{t ? num(t.visitors_goal) : "—"}</div></div></div>
            <div className="muted">{ov.projection.days_to_event} days to event · {ov.projection.registrations_per_day_last_14} registrations/day (last 14 days)</div>
          </div>
          <div className="assume" style={{ marginTop: 8 }}>Assumption-based: {ov.projection.method} Show-up {Math.round(ov.projection.assumptions.assumed_showup_rate * 100)}%, walk-ins {ov.projection.assumptions.assumed_walkins} (edit in Data &amp; settings).</div>
        </div>
      )}

      <div className="grid two">
        <div className="card">
          <h2>Funnel</h2>
          <ResponsiveContainer width="100%" height={230}>
            <BarChart data={funnel} layout="vertical" margin={{ left: 20, right: 40 }}>
              <XAxis type="number" hide />
              <YAxis type="category" dataKey="stage" width={110} tick={{ fontSize: 12 }} />
              <Tooltip formatter={(v: any) => num(v)} />
              <Bar dataKey="value" fill="#14213d" radius={[0, 4, 4, 0]}>
                <LabelList dataKey="value" position="right" formatter={(v: any) => num(v)} style={{ fontSize: 12 }} />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
          <div className="muted">
            Identified → registered {pc(ov.conversion_pct.identified_to_registered)} · registered → confirmed {pc(ov.conversion_pct.registered_to_confirmed)}
            {ov.conversion_pct.registered_to_visitor != null && <> · registered → visitor {pc(ov.conversion_pct.registered_to_visitor)}</>}
          </div>
        </div>
        <div className="card">
          <h2>Weekly registrations and cost per registration</h2>
          <ResponsiveContainer width="100%" height={250}>
            <ComposedChart data={data.weekly} margin={{ right: 10 }}>
              <CartesianGrid stroke="#eee" vertical={false} />
              <XAxis dataKey="week_start" tickFormatter={(d) => d.slice(5)} tick={{ fontSize: 11 }} />
              <YAxis yAxisId="l" tick={{ fontSize: 11 }} />
              <YAxis yAxisId="r" orientation="right" tick={{ fontSize: 11 }} tickFormatter={(v) => `₹${v}`} />
              <Tooltip formatter={(v: any, n: any) => (String(n).includes("₹") ? inr(v) : num(v))} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Bar yAxisId="l" dataKey="registrations" name="Registrations" fill="#14213d" />
              <Line yAxisId="r" dataKey="cost_per_registration_inr" name="₹ per registration" stroke="#d2632a" strokeWidth={2} dot={false} connectNulls />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="grid two">
        <div className="card">
          <h2>What’s working and what isn’t</h2>
          {data.insights.length === 0 && <div className="muted">No issues detected for this date.</div>}
          {data.insights.map((s: any, i: number) => (
            <div key={i} className={`insight ${s.kind}`}>
              <div className="t">{s.kind === "good" ? "Working: " : s.kind === "bad" ? "Problem: " : "Watch: "}{s.title}</div>
              <div className="d">{s.detail}</div>
              {s.suggested_task && (
                <div className="row" style={{ marginTop: 6 }}>
                  <button onClick={() => makeTask(i, s.suggested_task)} disabled={!!made[i]}>+ Task: {s.suggested_task.title}</button>
                  {made[i] && <span className="muted">{made[i]}</span>}
                </div>
              )}
            </div>
          ))}
        </div>
        <div className="card scroll">
          <h2>Campaigns ranked by cost per registration</h2>
          <table>
            <thead><tr><th>Campaign</th><th>Signal</th><th className="n">₹/reg</th><th className="n">Last 14d ₹/reg</th><th className="n">Show-up</th><th className="n">₹/visitor</th></tr></thead>
            <tbody>
              {camps.map((c: any) => (
                <tr key={c.campaign_id} title={c.signal_reason}>
                  <td>{c.campaign_name}</td>
                  <td><SignalBadge s={c.signal} /></td>
                  <td className="n">{inr(c.cost_per_registration_inr)}</td>
                  <td className="n">{inr(c.last14_cost_per_registration_inr)}</td>
                  <td className="n">{pc(c.showup_pct)}</td>
                  <td className="n">{inr(c.cost_per_visitor_inr)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="muted" style={{ marginTop: 6 }}>Signal = last-14-day cost per registration vs each campaign’s scale and stop lines (edit in Campaigns). Hover a row for the reason.</div>
        </div>
      </div>
    </div>
  );
}
