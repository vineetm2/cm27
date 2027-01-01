// Backup names: intake-2026-12-28T14.db is the copy made in the 14:00 hour, India time.
// Copies from before hourly backups have no hour (intake-2026-12-28.db). They sort first within their day.
const NAME = /^intake-(\d{4}-\d\d-\d\d)(T\d\d)?\.db$/;

// Oldest first.
export const backupNames = (files) => files.filter((f) => NAME.test(f)).sort();

// Keeps the newest `hourly` copies, plus the last copy of each of the newest `daily` days that have one.
// Counts copies rather than age, so an app that was off for weeks never deletes its only backups.
export function expiredBackups(files, { hourly = 24, daily = 14 } = {}) {
  const names = backupNames(files);
  const lastOfDay = new Map(names.map((f) => [NAME.exec(f)[1], f]));
  const keep = new Set([...names.slice(-hourly), ...[...lastOfDay.values()].slice(-daily)]);
  return names.filter((f) => !keep.has(f));
}

// `when` is an hour (2026-12-28T14) or a day (2026-12-28), which means that day's last copy.
export function findBackup(files, when) {
  if (!/^\d{4}-\d\d-\d\d(T\d\d)?$/.test(when)) return null;
  return backupNames(files).filter((f) => f.startsWith(`intake-${when}`)).at(-1) ?? null;
}
