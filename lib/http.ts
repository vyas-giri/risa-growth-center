import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { ensureSeeded } from "./seed";

export function handler<T extends any[]>(fn: (...args: T) => Promise<unknown>) {
  return async (...args: T) => {
    try {
      await ensureSeeded();
      const data = await fn(...args);
      return NextResponse.json(data ?? { ok: true });
    } catch (e: any) {
      const msg = e instanceof ZodError ? e.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") : String(e?.message || e);
      return NextResponse.json({ error: msg }, { status: e instanceof ZodError ? 400 : 500 });
    }
  };
}

export function asOfFrom(req: Request) {
  const u = new URL(req.url);
  const d = u.searchParams.get("as_of");
  return d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : "2025-04-20";
}
