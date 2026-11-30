"use client";
import { useEffect, useRef, useState } from "react";
import { api, jsonInit } from "./api";

interface Msg {
  role: "user" | "assistant";
  content: string;
  trace?: { name: string; args: any; ok: boolean; result_preview: string }[];
  proposals?: { kind: string; summary: string; payload: any; reason: string; state?: string }[];
  error?: boolean;
}

const STARTERS = [
  "Which campaigns should we scale, change or stop right now, and why?",
  "Where is the biggest bottleneck in the funnel?",
  "How much budget is left and how is it pacing against the target?",
  "Compare Paid Social and College Partnerships on cost per visitor.",
  "Which colleges do our visitors come from?",
];

/** Minimal, safe markdown: **bold**, bullet lists, paragraphs. */
function Md({ text }: { text: string }) {
  const blocks = text.split(/\n{2,}/);
  const inline = (s: string, k: number) =>
    s.split(/(\*\*[^*]+\*\*)/g).map((p, i) => (p.startsWith("**") && p.endsWith("**") ? <b key={`${k}-${i}`}>{p.slice(2, -2)}</b> : <span key={`${k}-${i}`}>{p}</span>));
  return (
    <>
      {blocks.map((b, bi) => {
        const lines = b.split("\n");
        if (lines.every((l) => /^\s*([-*•]|\d+\.)\s+/.test(l))) {
          return <ul key={bi}>{lines.map((l, li) => <li key={li}>{inline(l.replace(/^\s*([-*•]|\d+\.)\s+/, ""), li)}</li>)}</ul>;
        }
        return <p key={bi}>{lines.map((l, li) => <span key={li}>{inline(l.replace(/^#+\s*/, ""), li)}{li < lines.length - 1 && <br />}</span>)}</p>;
      })}
    </>
  );
}

export default function Copilot({ asOf, onChanged }: { asOf: string; onChanged: () => void }) {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try { const s = localStorage.getItem("copilot-chat"); if (s) setMsgs(JSON.parse(s)); } catch {}
  }, []);
  useEffect(() => {
    try { localStorage.setItem("copilot-chat", JSON.stringify(msgs.slice(-40))); } catch {}
    end.current?.scrollIntoView({ behavior: "smooth" });
  }, [msgs]);

  async function send(q: string) {
    if (!q.trim() || busy) return;
    const history = msgs.filter((m) => !m.error).map((m) => ({ role: m.role, content: m.content }));
    setMsgs((m) => [...m, { role: "user", content: q }]);
    setInput("");
    setBusy(true);
    try {
      const r = await api("/api/copilot", jsonInit("POST", { question: q, as_of: asOf, history }));
      setMsgs((m) => [...m, { role: "assistant", content: r.reply, trace: r.trace, proposals: r.proposals }]);
    } catch (e: any) {
      setMsgs((m) => [...m, { role: "assistant", content: `Sorry, I couldn't answer: ${e.message}`, error: true }]);
    } finally {
      setBusy(false);
    }
  }

  async function decide(mi: number, pi: number, accept: boolean) {
    const p = msgs[mi].proposals![pi];
    let state = "Dismissed";
    if (accept) {
      try {
        if (p.kind === "create_task") await api("/api/tasks", jsonInit("POST", p.payload));
        else await api(`/api/campaigns/${p.payload.campaign_id}`, jsonInit("PATCH", p.payload.patch));
        state = "Confirmed and saved";
        onChanged();
      } catch (e: any) {
        state = `Failed: ${e.message}`;
      }
    }
    setMsgs((m) => m.map((x, i) => (i !== mi ? x : { ...x, proposals: x.proposals!.map((y, j) => (j === pi ? { ...y, state } : y)) })));
  }

  return (
    <>
      <div className="chat-head">
        <h2 style={{ marginBottom: 2 }}>AI Growth Analyst</h2>
        <div className="muted">Answers from the live data as of <b>{asOf}</b>. Proposed tasks and changes wait for your confirmation.</div>
        {msgs.length > 0 && <button className="ghost" style={{ marginTop: 6, fontSize: 12 }} onClick={() => setMsgs([])}>Clear chat</button>}
      </div>
      <div className="chat-body">
        {msgs.length === 0 && (
          <div>
            <div className="muted">Try:</div>
            <div className="chips">{STARTERS.map((s) => <button key={s} onClick={() => send(s)}>{s}</button>)}</div>
          </div>
        )}
        {msgs.map((m, i) => (
          <div key={i} className={`msg ${m.role}`}>
            <div className="bubble"><Md text={m.content} /></div>
            {m.proposals?.map((p, j) => (
              <div className="proposal" key={j}>
                <div><b>{p.kind === "create_task" ? "Proposed task" : "Proposed campaign change"}:</b> {p.summary}</div>
                <div className="muted">Why: {p.reason}</div>
                {p.state ? <div className="muted" style={{ marginTop: 4 }}>{p.state}</div> : (
                  <div className="row" style={{ marginTop: 6 }}>
                    <button className="primary" onClick={() => decide(i, j, true)}>Confirm</button>
                    <button onClick={() => decide(i, j, false)}>Dismiss</button>
                  </div>
                )}
              </div>
            ))}
            {m.trace && m.trace.length > 0 && (
              <details className="trace">
                <summary>Data used ({m.trace.length} {m.trace.length === 1 ? "call" : "calls"})</summary>
                {m.trace.map((t, k) => (
                  <div key={k} style={{ marginTop: 4 }}>
                    <b>{t.name}</b>{t.ok ? "" : " (error)"} <code>{JSON.stringify(t.args)}</code>
                    <div><code>{t.result_preview}</code></div>
                  </div>
                ))}
              </details>
            )}
          </div>
        ))}
        {busy && <div className="muted">Analysing…</div>}
        <div ref={end} />
      </div>
      <div className="chat-input">
        <textarea value={input} placeholder="Ask about performance, bottlenecks, budget…" onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(input); } }} />
        <button className="primary" onClick={() => send(input)} disabled={busy || !input.trim()}>Ask</button>
      </div>
    </>
  );
}
