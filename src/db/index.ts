import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres, { type Sql } from "postgres";
import { getDatabaseUrl } from "@/lib/env";
import * as schema from "./schema";

type Database = PostgresJsDatabase<typeof schema>;

declare global {
  var __codelensSql: Sql | undefined;
  var __codelensDb: Database | undefined;
}

/**
 * Lazy singleton Drizzle client backed by `postgres-js`.
 * Uses `prepare: false` so it works cleanly with Supabase Transaction Pooler (PgBouncer port 6543).
 */
export function getDb(): Database {
  if (globalThis.__codelensDb) {
    return globalThis.__codelensDb;
  }

  const client =
    globalThis.__codelensSql ??
    postgres(getDatabaseUrl(), {
      prepare: false,
      max: process.env.NODE_ENV === "production" ? 5 : 10,
    });

  const db = drizzle(client, { schema });

  if (process.env.NODE_ENV !== "production") {
    globalThis.__codelensSql = client;
    globalThis.__codelensDb = db;
  }

  return db;
}

export * from "./schema";
