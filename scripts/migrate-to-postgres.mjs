// Copies a data folder (including secrets/) into Postgres.
//
//   npm run build
//   DATABASE_URL=postgres://... node scripts/migrate-to-postgres.mjs [data folder]   (default: DATA_DIR, else ./data)
//
// Stop the server first, then start it with DATABASE_URL set. Run it again to refresh; rows are
// replaced by id and the folder is never changed. Keep the same KEYS_SECRET: secrets/ is copied encrypted.
import path from "node:path";
import { Pool } from "pg";
import { migrate } from "../dist/node/server/migrations.js";
import { importData } from "../dist/node/server/importData.js";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("Set DATABASE_URL.");
  process.exit(1);
}
const root = path.resolve(process.argv[2] ?? process.env.DATA_DIR ?? "data");
const pool = new Pool({ connectionString: url, max: 2 });
try {
  const applied = await migrate(pool);
  if (applied.length) console.log(`Applied migrations: ${applied.join(", ")}`);
  const r = await importData(pool, root);
  console.log(
    `Copied from ${root}: ${r.documents} documents, ${r.state} state files, ${r.history} history entries, ${r.thumbnails} thumbnails, ${r.uploads} uploaded pictures, ${r.secrets} secrets.`,
  );
  if (r.skipped.length) console.warn(`Skipped ${r.skipped.length}:\n  ${r.skipped.join("\n  ")}`);
} finally {
  await pool.end();
}
