import { handler } from "@/lib/http";
import { recentChanges } from "@/lib/actions";
export const dynamic = "force-dynamic";
export const GET = handler(async () => recentChanges(30));
