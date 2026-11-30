import { handler } from "@/lib/http";
import { updateTask, deleteTask } from "@/lib/actions";
export const dynamic = "force-dynamic";
export const PATCH = handler(async (req: Request, { params }: { params: { id: string } }) => updateTask(Number(params.id), await req.json()));
export const DELETE = handler(async (_req: Request, { params }: { params: { id: string } }) => deleteTask(Number(params.id)));
