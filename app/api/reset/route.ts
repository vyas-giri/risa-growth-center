import fs from "fs";
import { handler } from "@/lib/http";
import { loadWorkbook, DEFAULT_XLSX } from "@/lib/seed";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
export const POST = handler(async () => ({ loaded: await loadWorkbook(fs.readFileSync(DEFAULT_XLSX), "user reset") }));
