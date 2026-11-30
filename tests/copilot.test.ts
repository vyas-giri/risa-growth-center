import fs from "fs";
import { beforeAll, describe, expect, it } from "vitest";
import { loadWorkbook, DEFAULT_XLSX, ensureSchema } from "../lib/seed";
import { askCopilot, ChatMessage, LLM } from "../lib/copilot";
import { calculate, guardSql } from "../lib/tools";
import { listTasks } from "../lib/actions";

beforeAll(async () => {
  await ensureSchema();
  await loadWorkbook(fs.readFileSync(DEFAULT_XLSX));
});

/** A scripted fake model: each step returns the next scripted message; records what it saw. */
function scripted(steps: ((msgs: ChatMessage[]) => ChatMessage)[]) {
  const seen: ChatMessage[][] = [];
  const llm: LLM = async (messages) => {
    seen.push(JSON.parse(JSON.stringify(messages)));
    const f = steps[seen.length - 1];
    if (!f) throw new Error("script exhausted");
    return f(messages);
  };
  return { llm, seen };
}
const call = (id: string, name: string, args: object): ChatMessage => ({
  role: "assistant", content: "", tool_calls: [{ id, type: "function", function: { name, arguments: JSON.stringify(args) } }],
});
const lastTool = (m: ChatMessage[]) => JSON.parse(m[m.length - 1].content);

describe("calculator and SQL guard", () => {
  it("does exact arithmetic", () => {
    expect(calculate("93000 / 340")).toBeCloseTo(273.529412, 5);
    expect(calculate("(2478 - 2050) / 2050 * 100")).toBeCloseTo(20.878049, 5);
    expect(calculate("50% * 1,000")).toBe(500);
    expect(() => calculate("1/0")).toThrow();
    expect(() => calculate("process.exit()")).toThrow();
  });
  it("blocks writes and multiple statements", () => {
    expect(() => guardSql("DELETE FROM tasks")).toThrow();
    expect(() => guardSql("SELECT 1; DROP TABLE tasks")).toThrow();
    expect(() => guardSql("WITH x AS (DELETE FROM tasks RETURNING *) SELECT * FROM x")).toThrow();
    expect(guardSql("select count(*) from v_people;")).toContain("LIMIT 200");
  });
});

describe("agent loop", () => {
  it("answers from live data via tools", async () => {
    const { llm, seen } = scripted([
      () => call("1", "get_campaigns", { campaign_ids: ["C02"] }),
      (m) => {
        const r = lastTool(m);
        return { role: "assistant", content: `Paid Social cost per visitor is ₹${r.campaigns[0].cost_per_visitor_inr}.` };
      },
    ]);
    const out = await askCopilot([], "What does a paid social visitor cost?", "2025-04-20", llm);
    expect(out.reply).toContain("₹274");
    expect(out.trace[0].name).toBe("get_campaigns");
    expect(seen[0][0].content).toContain("2025-04-20"); // system prompt carries the snapshot
  });

  it("passes conversation history for follow-ups", async () => {
    const { llm, seen } = scripted([() => ({ role: "assistant", content: "ok" })]);
    await askCopilot([{ role: "user", content: "Which channel is cheapest?" }, { role: "assistant", content: "Student Referrals." }], "And its show-up rate?", "2025-04-20", llm);
    expect(seen[0].map((m) => m.content)).toContain("Student Referrals.");
  });

  it("returns tool errors to the model instead of crashing", async () => {
    const { llm } = scripted([
      () => call("1", "run_sql", { query: "DROP TABLE tasks" }),
      (m) => ({ role: "assistant", content: lastTool(m).error ? "That query isn't allowed." : "ran" }),
    ]);
    const out = await askCopilot([], "drop tasks", "2025-04-20", llm);
    expect(out.reply).toBe("That query isn't allowed.");
    expect(out.trace[0].ok).toBe(false);
  });

  it("proposes tasks without creating them", async () => {
    const before = (await listTasks()).length;
    const { llm } = scripted([
      () => call("1", "propose_task", { title: "Pause Paid Social prospecting", campaign_id: "C02", reason: "Last-14-day CPR ₹348 > stop line ₹250", priority: "high" }),
      () => ({ role: "assistant", content: "I've proposed a task for you to confirm." }),
    ]);
    const out = await askCopilot([], "Create a task to pause paid social", "2025-03-20", llm);
    expect(out.proposals).toHaveLength(1);
    expect(out.proposals[0].payload.owner_name).toBeTruthy();
    expect((await listTasks()).length).toBe(before);
  });

  it("uses the snapshot date the UI selected", async () => {
    const { llm } = scripted([
      () => call("1", "get_overview", {}),
      (m) => ({ role: "assistant", content: String(lastTool(m).funnel.verified_visitors) }),
    ]);
    expect((await askCopilot([], "visitors?", "2025-03-01", llm)).reply).toBe("0");
  });
});
