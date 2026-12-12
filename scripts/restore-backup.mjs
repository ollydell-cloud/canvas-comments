// Writes a backup from GET /api/export back into a data folder.
//
//   npm run build
//   node scripts/restore-backup.mjs <backup.json.gz> <data folder>
//
// Stop the server first: it holds the data in memory and would overwrite restored files. Files in
// the backup replace the same files in the folder; others are left alone. Restore into an empty
// folder for an exact copy. A backup encrypted by the Backup workflow must be decrypted first (see
// technical/deployment.md, Backups).
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { restoreData } from "../dist/node/server/backup.js";

const [file, root] = process.argv.slice(2);
if (!file || !root) {
  console.error("Usage: node scripts/restore-backup.mjs <backup.json.gz> <data folder>");
  process.exit(1);
}
const backup = JSON.parse(gunzipSync(readFileSync(file)).toString("utf8"));
const count = await restoreData(backup, root);
console.log(`Restored ${count} files from ${backup.exportedAt} into ${root}`);
