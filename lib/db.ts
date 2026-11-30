/**
 * Database access. Uses Postgres when DATABASE_URL / POSTGRES_URL is set (Vercel + Neon/Supabase),
 * otherwise an embedded Postgres (PGlite) so the app and tests run with zero setup.
 */
import { Pool } from "pg";

type Row = Record<string, any>;

interface Driver {
  query(text: string, params?: unknown[]): Promise<Row[]>;
  exec(text: string): Promise<void>;
}

const g = globalThis as unknown as { __driver?: Promise<Driver> };

function connectionString(): string | undefined {
  return process.env.DATABASE_URL || process.env.POSTGRES_URL || undefined;
}

async function makeDriver(): Promise<Driver> {
  const url = connectionString();
  if (url) {
    const pool = new Pool({
      connectionString: url,
      ssl: /localhost|127\.0\.0\.1/.test(url) ? undefined : { rejectUnauthorized: false },
      max: 3,
      statement_timeout: 15000,
    });
    return {
      async query(text, params) {
        const r = await pool.query(text, params as any[]);
        return r.rows;
      },
      async exec(text) {
        await pool.query(text);
      },
    };
  }
  const { PGlite } = await import("@electric-sql/pglite");
  const dir = process.env.PGLITE_DIR; // unset = in-memory (tests)
  const db = dir ? new PGlite(dir) : new PGlite();
  await db.waitReady;
  return {
    async query(text, params) {
      const r = await db.query<Row>(text, params as any[]);
      return r.rows;
    },
    async exec(text) {
      await db.exec(text);
    },
  };
}

export function driver(): Promise<Driver> {
  if (!g.__driver) g.__driver = makeDriver();
  return g.__driver;
}

export async function q<T extends Row = Row>(text: string, params: unknown[] = []): Promise<T[]> {
  const d = await driver();
  return (await d.query(text, params)) as T[];
}

export async function exec(text: string): Promise<void> {
  const d = await driver();
  await d.exec(text);
}

/** Reset the cached driver (tests only). */
export function resetDriver() {
  g.__driver = undefined;
}
