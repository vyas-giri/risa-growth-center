import { handler } from "@/lib/http";
import { deleteManualSpend } from "@/lib/actions";
export const dynamic = "force-dynamic";
export const DELETE = handler(async (_req: Request, { params }: { params: { id: string } }) => deleteManualSpend(Number(params.id)));
