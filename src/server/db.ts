import { Pool } from "pg";
import { migrate } from "./migrations.js";
import { setDatabase } from "./persistence.js";

/**
 * Connects to Postgres when `STORAGE=postgres` (it then needs `DATABASE_URL`), applies the schema migrations and makes every
 * store use it (persistence.ts). With `STORAGE=files`, or unset, the stores keep using JSON files under the data folder.
 * Returns the pool, or null for files.
 */
export async function connectDatabase(env: NodeJS.ProcessEnv = process.env): Promise<Pool | null> {
  const storage = env.STORAGE?.trim() || "files";
  if (storage !== "files" && storage !== "postgres") throw new Error(`STORAGE must be "files" or "postgres", not "${storage}".`);
  if (storage === "files") return null;
  const url = env.DATABASE_URL?.trim();
  if (!url) throw new Error("STORAGE=postgres needs DATABASE_URL.");
  const pool = new Pool({ connectionString: url, max: Number(env.PGPOOL_MAX ?? 10) });
  pool.on("error", (err) => console.error("Postgres connection error:", err));
  const applied = await migrate(pool);
  if (applied.length) console.log(`Applied database migrations: ${applied.join(", ")}`);
  setDatabase(pool);
  console.log("Storage: Postgres");
  return pool;
}
