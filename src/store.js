import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { CONSENT, scoreLead } from './intake.js';
import { expiredBackups } from './backups.js';
import { istHour, responseDue } from './sla.js';

export class Store {
  constructor(path, sla) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.sla = sla;
    this.db = new DatabaseSync(path);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS leads (
        id TEXT PRIMARY KEY, created_at INTEGER NOT NULL, dedupe_key TEXT NOT NULL UNIQUE,
        phone TEXT NOT NULL, data TEXT NOT NULL, score INTEGER NOT NULL, score_parts TEXT NOT NULL,
        consent_at INTEGER NOT NULL, consent_version TEXT NOT NULL, consent_text TEXT NOT NULL,
        due_at INTEGER NOT NULL, alerted_at INTEGER,
        message TEXT, approved_by TEXT, approved_at INTEGER,
        contacted_at INTEGER, contacted_by TEXT, contact_channel TEXT, replied_at INTEGER);
      CREATE TABLE IF NOT EXISTS events (
        id INTEGER PRIMARY KEY, lead_id TEXT NOT NULL REFERENCES leads(id), at INTEGER NOT NULL,
        actor TEXT NOT NULL, type TEXT NOT NULL, detail TEXT);
      CREATE TABLE IF NOT EXISTS opt_outs (phone TEXT PRIMARY KEY, at INTEGER NOT NULL, actor TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS outbox (
        id INTEGER PRIMARY KEY, lead_id TEXT NOT NULL REFERENCES leads(id), kind TEXT NOT NULL,
        done_at INTEGER, attempts INTEGER NOT NULL DEFAULT 0, next_at INTEGER NOT NULL DEFAULT 0, error TEXT);`);
  }

  run(sql, ...args) { return this.db.prepare(sql).run(...args); }

  tx(fn) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      this.db.exec('COMMIT');
      return result;
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }

  event(id, actor, type, detail, now) {
    this.run('INSERT INTO events (lead_id, at, actor, type, detail) VALUES (?,?,?,?,?)', id, now, actor, type, detail);
  }

  queue(id, kind) { this.run('INSERT INTO outbox (lead_id, kind) VALUES (?,?)', id, kind); }

  add(lead, now = Date.now()) {
    // Phone plus name, so siblings on one parent's number stay separate leads.
    const key = `${lead.phone}|${lead.studentName.toLowerCase()}`;
    return this.tx(() => {
      const existing = this.db.prepare('SELECT id FROM leads WHERE dedupe_key = ?').get(key);
      if (existing) {
        this.event(existing.id, 'form', 'repeat_enquiry', JSON.stringify(lead), now);
        return { id: existing.id, duplicate: true };
      }
      const id = randomUUID();
      const { total, parts } = scoreLead(lead);
      this.run(
        `INSERT INTO leads (id, created_at, dedupe_key, phone, data, score, score_parts, consent_at, consent_version, consent_text, due_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
        id, now, key, lead.phone, JSON.stringify(lead), total, JSON.stringify(parts), now, CONSENT.version, CONSENT.text, responseDue(now, this.sla));
      this.event(id, 'form', 'created', null, now);
      this.queue(id, 'create');
      return { id, duplicate: false };
    });
  }

  static SELECT = `SELECT l.*, o.at AS opted_out_at,
      (SELECT count(*) FROM events e WHERE e.lead_id = l.id AND e.type = 'repeat_enquiry') AS repeats,
      (SELECT count(*) FROM outbox x WHERE x.lead_id = l.id AND x.done_at IS NULL) AS unsynced,
      (SELECT error FROM outbox x WHERE x.lead_id = l.id AND x.done_at IS NULL ORDER BY x.id LIMIT 1) AS sync_error
    FROM leads l LEFT JOIN opt_outs o ON o.phone = l.phone`;

  hydrate(row) { return row && { ...row, lead: JSON.parse(row.data), parts: JSON.parse(row.score_parts) }; }
  get(id) { return this.hydrate(this.db.prepare(`${Store.SELECT} WHERE l.id = ?`).get(id)); }

  // Waiting leads first, by deadline then score; the rest by most recent.
  list(limit = 200) {
    return this.db.prepare(`${Store.SELECT}
      ORDER BY (l.contacted_at IS NOT NULL OR o.at IS NOT NULL),
        CASE WHEN l.contacted_at IS NULL THEN l.due_at ELSE -l.contacted_at END, l.score DESC LIMIT ?`)
      .all(limit).map((r) => this.hydrate(r));
  }

  // Share of leads answered in time, out of those answered or already past the deadline.
  stats(now = Date.now()) {
    const r = this.db.prepare(`SELECT
        count(*) FILTER (WHERE l.contacted_at IS NULL AND o.at IS NULL) AS waiting,
        count(*) FILTER (WHERE l.contacted_at IS NULL AND o.at IS NULL AND l.due_at < ?1) AS overdue,
        count(*) FILTER (WHERE l.contacted_at <= l.due_at) AS on_time,
        count(*) FILTER (WHERE l.contacted_at IS NOT NULL OR (o.at IS NULL AND l.due_at < ?1)) AS judged
      FROM leads l LEFT JOIN opt_outs o ON o.phone = l.phone`).get(now);
    return { ...r, onTimePct: r.judged ? Math.round((100 * r.on_time) / r.judged) : null };
  }

  // Returns an error message, or null when the action was applied.
  act(id, action, actor, { message } = {}, now = Date.now()) {
    return this.tx(() => {
      const row = this.get(id);
      if (!row) return 'Lead not found.';
      if (row.opted_out_at) return 'This contact has opted out. Do not message or call them.';

      if (action === 'approve') {
        const clean = String(message ?? '').trim().slice(0, 1500);
        if (!clean) return 'The message is empty.';
        if (!/\bSTOP\b/.test(clean)) return 'Keep the STOP opt-out line in the message.';
        if (row.contacted_at) return 'This lead has already been contacted.';
        this.run('UPDATE leads SET message=?, approved_by=?, approved_at=? WHERE id=?', clean, actor, now, id);
        this.event(id, actor, 'approved', clean, now);
      } else if (action === 'sent' || action === 'called') {
        if (action === 'sent' && !row.approved_at) return 'Approve the message first.';
        if (row.contacted_at) return 'This lead has already been contacted.';
        this.run('UPDATE leads SET contacted_at=?, contacted_by=?, contact_channel=? WHERE id=?',
          now, actor, action === 'sent' ? 'WhatsApp' : 'phone', id);
        this.event(id, actor, action, null, now);
        this.queue(id, 'contacted');
      } else if (action === 'replied') {
        if (!row.contacted_at) return 'Record the first contact before a reply.';
        if (row.replied_at) return 'A reply is already recorded.';
        const s = scoreLead(row.lead, { repliedWithinMs: now - row.contacted_at });
        this.run('UPDATE leads SET replied_at=?, score=?, score_parts=? WHERE id=?', now, s.total, JSON.stringify(s.parts), id);
        this.event(id, actor, 'replied', null, now);
      } else if (action === 'optout') {
        this.run('INSERT INTO opt_outs (phone, at, actor) VALUES (?,?,?)', row.phone, now, actor);
        for (const l of this.db.prepare('SELECT id FROM leads WHERE phone = ?').all(row.phone)) {
          this.event(l.id, actor, 'opted_out', null, now);
          this.queue(l.id, 'opted_out');
        }
      } else return 'Unknown action.';
      return null;
    });
  }

  dueForAlert(now = Date.now()) {
    return this.db.prepare(`${Store.SELECT} WHERE l.contacted_at IS NULL AND l.alerted_at IS NULL AND o.at IS NULL AND l.due_at <= ?`)
      .all(now).map((r) => this.hydrate(r));
  }
  markAlerted(id, now = Date.now()) { this.run('UPDATE leads SET alerted_at=? WHERE id=?', now, id); }

  // Only the oldest unfinished job per lead, so CMMID never sees an update before its create.
  dueJobs(now = Date.now()) {
    return this.db.prepare(`SELECT * FROM outbox WHERE next_at <= ? AND id IN
      (SELECT min(id) FROM outbox WHERE done_at IS NULL GROUP BY lead_id) ORDER BY id LIMIT 50`).all(now);
  }
  jobDone(id, now = Date.now()) { this.run('UPDATE outbox SET done_at=?, error=NULL WHERE id=?', now, id); }
  jobFailed(job, error, now = Date.now()) {
    const wait = Math.min(30_000 * 2 ** job.attempts, 3_600_000);
    this.run('UPDATE outbox SET attempts=attempts+1, next_at=?, error=? WHERE id=?', now + wait, String(error).slice(0, 200), job.id);
  }

  // One consistent copy per hour (India time). Returns the new file, or null if this hour's exists.
  backup(dir, now = Date.now(), keep) {
    mkdirSync(dir, { recursive: true });
    const file = join(dir, `intake-${istHour(now)}.db`);
    if (existsSync(file)) return null;
    // Leftovers from a crash or a full disk. Each hour has a new name, so nothing else would clear them.
    for (const f of readdirSync(dir)) if (/^intake-.*\.db\.partial$/.test(f)) rmSync(join(dir, f));
    // Write under another name first, so a crash never leaves a half-written backup.
    const partial = `${file}.partial`;
    this.db.prepare('VACUUM INTO ?').run(partial);
    renameSync(partial, file);
    for (const f of expiredBackups(readdirSync(dir), keep)) rmSync(join(dir, f));
    return file;
  }
}
