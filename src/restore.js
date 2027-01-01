// Usage, with the app stopped: node src/restore.js 2026-12-28T14
// Puts that hour's backup in place. A date alone means the last copy from that day.
// The current database is moved aside, never deleted.
import { copyFileSync, existsSync, mkdirSync, readdirSync, renameSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { backupNames, findBackup } from './backups.js';

const { DB_PATH: db = 'data/intake.db', BACKUP_DIR: dir } = process.env;
const when = process.argv[2] ?? '';
const files = dir && existsSync(dir) ? readdirSync(dir) : [];
const backup = findBackup(files, when);
if (!backup) {
  console.error(`No backup found for "${when}". Give an hour as YYYY-MM-DDTHH or a date as YYYY-MM-DD.`);
  console.error(`Available: ${backupNames(files).map((f) => f.slice(7, -3)).join(', ') || 'none'}`);
  process.exit(1);
}
const aside = join(dirname(db), `replaced-${Date.now()}`);
mkdirSync(aside);
for (const f of [db, `${db}-wal`, `${db}-shm`]) if (existsSync(f)) renameSync(f, join(aside, basename(f)));
copyFileSync(join(dir, backup), db);
console.log(`Restored ${backup}. The previous database is in ${aside}.`);
