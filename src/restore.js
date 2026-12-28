// Usage, with the app stopped: node src/restore.js 2026-12-28
// Puts that day's backup in place. The current database is moved aside, never deleted.
import { copyFileSync, existsSync, mkdirSync, renameSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

const { DB_PATH: db = 'data/intake.db', BACKUP_DIR: dir } = process.env;
const day = process.argv[2] ?? '';
const backup = join(dir ?? '', `intake-${day}.db`);
if (!dir || !/^\d{4}-\d\d-\d\d$/.test(day) || !existsSync(backup)) {
  console.error(`No backup found for "${day}". Give a date as YYYY-MM-DD.`);
  process.exit(1);
}
const aside = join(dirname(db), `replaced-${Date.now()}`);
mkdirSync(aside);
for (const f of [db, `${db}-wal`, `${db}-shm`]) if (existsSync(f)) renameSync(f, join(aside, basename(f)));
copyFileSync(backup, db);
console.log(`Restored ${day}. The previous database is in ${aside}.`);
