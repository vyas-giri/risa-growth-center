import { handler } from "@/lib/http";
import { askCopilot } from "@/lib/copilot";
import { z } from "zod";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
const Body = z.object({
  question: z.string().min(1).max(2000),
  as_of: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  history: z.array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().max(8000) })).max(30).default([]),
});
export const POST = handler(async (req: Request) => {
  const b = Body.parse(await req.json());
  return askCopilot(b.history, b.question, b.as_of);
});
