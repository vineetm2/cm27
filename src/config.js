export function loadConfig(env = process.env) {
  const errors = [];

  const staff = new Map();
  for (const entry of (env.STAFF_USERS ?? '').split(',').filter((s) => s.trim())) {
    const i = entry.indexOf(':');
    const name = entry.slice(0, i).trim();
    const password = entry.slice(i + 1).trim();
    if (i < 1 || password.length < 12) errors.push('STAFF_USERS: each entry must be name:password with a 12+ character password');
    else staff.set(name, password);
  }
  if (!staff.size && !errors.length) errors.push('STAFF_USERS is required');
  if (!env.PRIVACY_CONTACT) errors.push('PRIVACY_CONTACT is required');

  const hours = /^(\d\d):(\d\d)-(\d\d):(\d\d)$/.exec(env.STAFF_HOURS || '10:00-19:00');
  const openMin = hours ? hours[1] * 60 + +hours[2] : 0;
  const closeMin = hours ? hours[3] * 60 + +hours[4] : 0;
  if (!hours || openMin >= closeMin || closeMin > 1440) errors.push('STAFF_HOURS must look like 10:00-19:00');
  const days = (env.STAFF_DAYS || '1,2,3,4,5,6').split(',').map((d) => Number(d.trim()));
  if (!days.every((d) => Number.isInteger(d) && d >= 0 && d <= 6)) errors.push('STAFF_DAYS must be numbers 0-6');
  const slaMinutes = Number(env.SLA_MINUTES || 15);
  if (!(slaMinutes > 0)) errors.push('SLA_MINUTES must be a positive number');

  const cm = [env.CMMID_URL, env.CMMID_PUBLISHABLE_KEY, env.CMMID_EMAIL, env.CMMID_PASSWORD];
  if (cm.some(Boolean) && !cm.every(Boolean)) errors.push('Set all four CMMID_ variables, or none');

  if (errors.length) throw new Error(errors.join('\n'));
  return {
    port: Number(env.PORT || 3000),
    dbPath: env.DB_PATH || 'data/intake.db',
    backupDir: env.BACKUP_DIR || null,
    baseUrl: (env.BASE_URL || 'http://localhost:3000').replace(/\/$/, ''),
    staff,
    privacyContact: env.PRIVACY_CONTACT,
    sla: { minutes: slaMinutes, openMin, closeMin, days },
    alertWebhook: env.ALERT_WEBHOOK_URL || null,
    cmmid: cm.every(Boolean) ? { url: cm[0].replace(/\/$/, ''), key: cm[1], email: cm[2], password: cm[3] } : null,
    trustProxy: env.TRUST_PROXY === '1',
  };
}
