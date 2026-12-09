import fs from "node:fs";
import path from "node:path";
import * as schema from "@shared/schema";

// EnerJee can run against three databases:
//   - no DATABASE_URL     -> an embedded Postgres (PGlite) stored in .data/pglite,
//                            so the app runs from a fresh checkout with no setup
//   - a Neon URL          -> Neon's serverless driver (the original hosted setup)
//   - any other URL       -> a standard Postgres server through node-postgres
// The schema in shared/schema.ts is applied from ./migrations at startup in every mode.

export type DbMode = "embedded" | "neon" | "postgres";

const migrationsFolder = path.resolve(process.cwd(), "migrations");

async function createDb() {
  const url = process.env.DATABASE_URL;

  if (!url) {
    const { PGlite } = await import("@electric-sql/pglite");
    const { drizzle } = await import("drizzle-orm/pglite");
    const { migrate } = await import("drizzle-orm/pglite/migrator");
    const dataDir = process.env.PGLITE_DATA_DIR ?? path.resolve(process.cwd(), ".data", "pglite");
    fs.mkdirSync(path.dirname(dataDir), { recursive: true });
    const client = new PGlite(dataDir);
    const db = drizzle(client, { schema });
    await migrate(db, { migrationsFolder });
    return { db, mode: "embedded" as DbMode };
  }

  if (/\.neon\.tech/.test(url)) {
    const { Pool, neonConfig } = await import("@neondatabase/serverless");
    const { drizzle } = await import("drizzle-orm/neon-serverless");
    const { migrate } = await import("drizzle-orm/neon-serverless/migrator");
    const ws = (await import("ws")).default;
    neonConfig.webSocketConstructor = ws;
    const pool = new Pool({ connectionString: url });
    const db = drizzle({ client: pool, schema });
    await migrate(db, { migrationsFolder });
    return { db, mode: "neon" as DbMode };
  }

  const pg = (await import("pg")).default;
  const { drizzle } = await import("drizzle-orm/node-postgres");
  const { migrate } = await import("drizzle-orm/node-postgres/migrator");
  const pool = new pg.Pool({ connectionString: url });
  const db = drizzle({ client: pool, schema });
  await migrate(db, { migrationsFolder });
  return { db, mode: "postgres" as DbMode };
}

const created = await createDb();

// All three drivers expose the same query builder; storage.ts only uses that shared surface.
export const db = created.db as unknown as import("drizzle-orm/node-postgres").NodePgDatabase<typeof schema>;
export const dbMode: DbMode = created.mode;
