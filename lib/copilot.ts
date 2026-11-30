/**
 * Tool-calling agent loop over an OpenAI-compatible Chat Completions API.
 * Default: Google Gemini's OpenAI-compatible endpoint (free tier via Google AI Studio).
 */
import { TOOL_SPECS, runTool, systemPrompt, Proposal } from "./tools";

export interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  tool_calls?: { id: string; type: "function"; function: { name: string; arguments: string } }[];
  tool_call_id?: string;
  name?: string;
}

export type LLM = (messages: ChatMessage[], tools: typeof OPENAI_TOOLS) => Promise<ChatMessage>;

export const OPENAI_TOOLS = TOOL_SPECS.map((t) => ({ type: "function" as const, function: t }));

export function llmFromEnv(): LLM {
  const key = process.env.LLM_API_KEY || process.env.GEMINI_API_KEY;
  const base = process.env.LLM_BASE_URL || "https://generativelanguage.googleapis.com/v1beta/openai";
  const model = process.env.LLM_MODEL || "gemini-2.5-flash";
  if (!key) {
    return async () => {
      throw new Error("No LLM key configured. Set GEMINI_API_KEY (free from Google AI Studio) in the environment.");
    };
  }
  return async (messages, tools) => {
    let lastErr: unknown;
    for (let attempt = 0; attempt < 3; attempt++) {
      const res = await fetch(`${base.replace(/\/$/, "")}/chat/completions`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
        body: JSON.stringify({ model, messages, tools, tool_choice: "auto", temperature: 0.1 }),
      });
      if (res.ok) {
        const data = await res.json();
        const m = data.choices?.[0]?.message;
        if (!m) throw new Error("The model returned no message.");
        return { role: "assistant", content: m.content ?? "", tool_calls: m.tool_calls };
      }
      lastErr = new Error(`LLM error ${res.status}: ${(await res.text()).slice(0, 300)}`);
      if (res.status !== 429 && res.status < 500) break;
      await new Promise((r) => setTimeout(r, 1200 * (attempt + 1)));
    }
    throw lastErr;
  };
}

export interface ToolTrace {
  name: string;
  args: Record<string, unknown>;
  ok: boolean;
  result_preview: string;
}

export interface CopilotReply {
  reply: string;
  trace: ToolTrace[];
  proposals: Proposal[];
}

const MAX_STEPS = 8;

/** history: prior user/assistant turns (text only). */
export async function askCopilot(
  history: { role: "user" | "assistant"; content: string }[],
  question: string,
  asOf: string,
  llm: LLM = llmFromEnv(),
): Promise<CopilotReply> {
  const messages: ChatMessage[] = [
    { role: "system", content: await systemPrompt(asOf) },
    ...history.slice(-12).map((h) => ({ role: h.role, content: h.content })),
    { role: "user", content: question },
  ];
  const ctx = { asOf, proposals: [] as Proposal[] };
  const trace: ToolTrace[] = [];

  for (let step = 0; step < MAX_STEPS; step++) {
    const msg = await llm(messages, OPENAI_TOOLS);
    const calls = msg.tool_calls || [];
    if (!calls.length) {
      return { reply: msg.content || "(no answer)", trace, proposals: ctx.proposals };
    }
    messages.push({ role: "assistant", content: msg.content || "", tool_calls: calls });
    for (const call of calls) {
      let args: Record<string, unknown> = {};
      let content: string;
      let ok = true;
      try {
        args = call.function.arguments ? JSON.parse(call.function.arguments) : {};
        const result = await runTool(call.function.name, args, ctx);
        content = JSON.stringify(result);
      } catch (e: any) {
        ok = false;
        content = JSON.stringify({ error: String(e?.message || e) });
      }
      if (content.length > 24000) content = content.slice(0, 24000) + '..."(truncated)"';
      trace.push({ name: call.function.name, args, ok, result_preview: content.slice(0, 400) });
      messages.push({ role: "tool", tool_call_id: call.id, name: call.function.name, content });
    }
  }
  return {
    reply: "I couldn't finish this analysis within the step limit. Try narrowing the question (one campaign or one date).",
    trace,
    proposals: ctx.proposals,
  };
}
