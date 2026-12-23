import { Pool } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-serverless";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as schema from "./schema";

/** Driver-independent database type, so tests can use an in-memory Postgres. */
export type AppDb = PgDatabase<PgQueryResultHKT, typeof schema>;

let db: AppDb | undefined;

/**
 * Lazy connection: nothing connects (or fails) until the first query, so
 * `next build` works without a database.
 *
 * We use Neon's WebSocket Pool driver rather than the HTTP driver because it
 * supports real transactions, which we need (e.g. creating a user's workspace).
 * On Vercel, use the POOLED connection string for DATABASE_URL.
 */
export function getDb(): AppDb {
  if (!db) {
    const url = process.env.DATABASE_URL;
    if (!url) {
      throw new Error(
        "DATABASE_URL is not set. Copy .env.example to .env.local and add your Neon connection string.",
      );
    }
    db = drizzle(new Pool({ connectionString: url }), { schema });
  }
  return db;
}

export { schema };
