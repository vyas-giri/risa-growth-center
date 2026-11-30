import { handler } from "@/lib/http";
import { addTargetVersion, listTargets } from "@/lib/actions";
export const dynamic = "force-dynamic";
export const GET = handler(async () => listTargets());
export const POST = handler(async (req: Request) => addTargetVersion(await req.json()));
