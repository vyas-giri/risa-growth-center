"use client";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/components/api";
import Overview from "@/components/Overview";
import Campaigns from "@/components/Campaigns";
import Tasks from "@/components/Tasks";
import DataPanel from "@/components/DataPanel";
import Copilot from "@/components/Copilot";

const QUICK: [string, string][] = [
  ["Launch", "2025-01-31"],
  ["1 Mar", "2025-03-01"],
  ["Revised plan", "2025-03-15"],
  ["1 Apr", "2025-04-01"],
  ["Event day 1", "2025-04-12"],
  ["Final", "2025-04-20"],
];

export default function Home() {
  const [meta, setMeta] = useState<any>(null);
  const [asOf, setAsOf] = useState("2025-04-01");
  const [tab, setTab] = useState<"overview" | "campaigns" | "tasks" | "data">("overview");
  const [data, setData] = useState<any>(null);
  const [tasks, setTasks] = useState<any[]>([]);
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(false);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    api("/api/meta").then(setMeta).catch((e) => setErr(e.message));
  }, [version]);

  const refresh = useCallback(async () => {
    setLoading(true);
    setErr("");
    try {
      const [d, t] = await Promise.all([api(`/api/dashboard?as_of=${asOf}`), api("/api/tasks")]);
      setData(d);
      setTasks(t);
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setLoading(false);
    }
  }, [asOf]);

  useEffect(() => { refresh(); }, [refresh, version]);
  const changed = () => setVersion((v) => v + 1);

  const ev = meta?.event;
  return (
    <div className="shell">
      <main className="main">
        <div className="topbar">
          <div>
            <h1>{ev?.event_name ?? "CampusFest"} · Attendee Growth Center</h1>
            <div className="sub">{ev ? `Event ${ev.event_starts_at.slice(0, 10)} to ${ev.event_ends_at.slice(0, 10)} · data ${ev.history_start} to ${ev.history_end} · ${ev.timezone}` : "Loading the dataset (first run loads it into the database)…"}</div>
          </div>
          <div className="datebar">
            <span className="muted">Snapshot (end of day)</span>
            <input type="date" value={asOf} min={ev?.history_start} max={ev?.history_end} onChange={(e) => e.target.value && setAsOf(e.target.value)} />
            {QUICK.map(([l, d]) => <button key={d} className={asOf === d ? "on" : ""} onClick={() => setAsOf(d)}>{l}</button>)}
          </div>
        </div>
        <div className="tabs">
          {([["overview", "Overview"], ["campaigns", "Campaigns"], ["tasks", `Tasks (${tasks.filter((t) => t.status !== "done").length} open)`], ["data", "Data & settings"]] as const).map(([k, l]) => (
            <button key={k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{l}</button>
          ))}
          {loading && <span className="muted" style={{ alignSelf: "center", marginLeft: 8 }}>Updating…</span>}
        </div>
        {err && <div className="err">{err}</div>}
        {data && tab === "overview" && <Overview data={data} onChanged={changed} />}
        {data && tab === "campaigns" && <Campaigns data={data} asOf={asOf} onChanged={changed} />}
        {data && tab === "tasks" && <Tasks tasks={tasks} campaigns={data.campaigns} onChanged={changed} />}
        {data && tab === "data" && <DataPanel campaigns={data.campaigns} asOf={asOf} onChanged={changed} />}
        {!data && !err && <div className="muted">Loading…</div>}
      </main>
      <aside className="side">
        <Copilot asOf={asOf} onChanged={changed} />
      </aside>
    </div>
  );
}
