import { handler } from "@/lib/http";
import { meta } from "@/lib/analytics";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
export const GET = handler(async () => meta());
