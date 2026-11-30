// Minimal OpenAI-compatible server that scripts a two-step tool call, for end-to-end checks.
import http from "http";
http.createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    const b = JSON.parse(body || "{}");
    const msgs = b.messages || [];
    const last = msgs[msgs.length - 1];
    let message;
    if (last.role === "user") {
      const q = last.content.toLowerCase();
      if (q.includes("college") && q.includes("come from")) {
        message = { role: "assistant", content: "The data can't answer that: visitors aren't recorded with a college. The closest I can show is visitors by campaign — College Partnerships brought 385 by 20 Apr. Collecting college at registration would answer it next time." };
      } else if (q.includes("task")) {
        message = { role: "assistant", content: "", tool_calls: [{ id: "t1", type: "function", function: { name: "propose_task", arguments: JSON.stringify({ title: "Pause Paid Social prospecting; keep retargeting", campaign_id: "C02", priority: "high", reason: "Last-14-day cost per registration is above the ₹250 stop line." }) } }] };
      } else {
        message = { role: "assistant", content: "", tool_calls: [{ id: "c1", type: "function", function: { name: "get_campaigns", arguments: "{}" } }] };
      }
    } else if (last.role === "tool") {
      const r = JSON.parse(last.content);
      if (r.campaigns) {
        const rows = r.campaigns.map((c) => `- **${c.campaign_name}**: ${c.signal} (${c.signal_reason})`).join("\n");
        message = { role: "assistant", content: `As of ${r.as_of}, here is each campaign's signal:\n\n${rows}` };
      } else {
        message = { role: "assistant", content: "I've proposed the task. Confirm it below to add it to the board." };
      }
    }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ choices: [{ message }] }));
  });
}).listen(4010, () => console.log("fake llm on 4010"));
