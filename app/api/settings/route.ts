import { handler } from "@/lib/http";
import { saveSettings } from "@/lib/actions";
import { getSettings } from "@/lib/analytics";
export const dynamic = "force-dynamic";
export const GET = handler(async () => getSettings());
export const POST = handler(async (req: Request) => saveSettings(await req.json()));
