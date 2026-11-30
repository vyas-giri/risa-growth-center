import { handler } from "@/lib/http";
import { loadWorkbook } from "@/lib/seed";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
export const POST = handler(async (req: Request) => {
  const form = await req.formData();
  const f = form.get("file");
  if (!f || typeof f === "string") throw new Error("Attach an .xlsx file");
  if (f.size > 8 * 1024 * 1024) throw new Error("File is larger than 8 MB");
  const report = await loadWorkbook(Buffer.from(await f.arrayBuffer()), "user upload");
  return { loaded: report };
});
