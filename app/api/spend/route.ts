import { handler } from "@/lib/http";
import { addSpend, listManualSpend } from "@/lib/actions";
export const dynamic = "force-dynamic";
export const GET = handler(async () => listManualSpend());
export const POST = handler(async (req: Request) => addSpend(await req.json()));
