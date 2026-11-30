import { handler } from "@/lib/http";
import { listTasks, createTask } from "@/lib/actions";
export const dynamic = "force-dynamic";
export const GET = handler(async () => listTasks());
export const POST = handler(async (req: Request) => {
  const body = await req.json();
  return createTask(body, body.created_by === "copilot" ? "user (confirmed copilot proposal)" : "user");
});
