import { createHash } from 'node:crypto';
import { CLASSES, COURSES, HELP, TIMELINE } from './intake.js';
import { istDate, istTime } from './sla.js';

const ACTOR = 'Lead intake agent';

// Fixed ids per lead make every write safe to retry.
const idFor = (leadId, kind) => {
  const h = createHash('sha256').update(`${leadId}:${kind}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
};

export class Cmmid {
  constructor({ url, key, email, password }, fetchFn = fetch) {
    Object.assign(this, { url, key, email, password, fetchFn, token: null });
  }

  async signIn() {
    const res = await this.fetchFn(`${this.url}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers: { apikey: this.key, 'content-type': 'application/json' },
      body: JSON.stringify({ email: this.email, password: this.password }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`CMMID sign-in failed (HTTP ${res.status})`);
    this.token = (await res.json()).access_token;
  }

  async request(method, path, body, retry = true) {
    if (!this.token) await this.signIn();
    const res = await this.fetchFn(`${this.url}/rest/v1/${path}`, {
      method,
      headers: {
        apikey: this.key,
        authorization: `Bearer ${this.token}`,
        'content-type': 'application/json',
        prefer: method === 'POST' ? 'resolution=ignore-duplicates,return=minimal' : 'return=minimal',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
    if (res.status === 401 && retry) {
      this.token = null;
      return this.request(method, path, body, false);
    }
    // Leave the response body out: database errors can quote personal data.
    if (!res.ok) throw new Error(`CMMID ${method} ${path.split('?')[0]} failed (HTTP ${res.status})`);
  }

  insert(table, row) { return this.request('POST', `${table}?on_conflict=id`, row); }

  activity(row, kind, message) {
    return this.insert('activities', { id: idFor(row.id, kind), student_id: row.id, actor_name: ACTOR, type: kind, message });
  }

  async create(row) {
    const l = row.lead;
    const notes = [
      `Course: ${COURSES[l.course]}`,
      l.course === 'medical' && 'MEDICAL: use the separate compliance workflow',
      l.classYear && `Class/year: ${CLASSES[l.classYear]}`,
      l.board && `Board: ${l.board}`,
      l.exam && `Exam status: ${l.exam}`,
      l.preferredCities && `Preferred cities: ${l.preferredCities}`,
      `Needs: ${HELP[l.help]}`,
      l.timeline && `Timeline: ${TIMELINE[l.timeline]}`,
      `Phone belongs to: ${l.filledBy}`,
      `Priority score at intake: ${row.score}/100 (call order only, not admission chance)`,
      `Consent: ${istTime(row.consent_at)} IST by ${l.filledBy}, notice ${row.consent_version}`,
    ].filter(Boolean).join('\n');

    await this.insert('students', {
      id: row.id,
      full_name: l.studentName,
      phone: `+${row.phone}`,
      city: l.city,
      neet_score: l.neetScore,
      budget: l.budgetLakh == null ? null : Math.round(l.budgetLakh * 100_000),
      // Explicit nulls: CMMID would otherwise fill in "General" and a 50% admission probability.
      category: null,
      admission_probability: null,
      lead_status: 'new',
      stage: 'lead',
      source: l.source,
      notes,
    });
    if (l.parentName) {
      await this.insert('parents', {
        id: idFor(row.id, 'parent'),
        student_id: row.id,
        full_name: l.parentName,
        relation: null,
        phone: l.filledBy === 'parent' ? `+${row.phone}` : null,
        readiness_score: null,
      });
    }
    await this.insert('tasks', {
      id: idFor(row.id, 'task'), student_id: row.id, title: `First response: ${l.studentName}`, due_date: istDate(row.due_at),
    });
    await this.activity(row, 'lead_created', `Lead captured with consent. Priority ${row.score}/100.`);
  }

  async contacted(row) {
    // Only from "new", so a status a counsellor has already set is never overwritten.
    await this.request('PATCH', `students?id=eq.${row.id}&lead_status=eq.new`, { lead_status: 'contacted' });
    await this.request('PATCH', `tasks?id=eq.${idFor(row.id, 'task')}`, { completed: true });
    const minutes = Math.round((row.contacted_at - row.created_at) / 60_000);
    const inTime = row.contacted_at <= row.due_at ? 'within' : 'after';
    await this.activity(row, 'first_response', `First response by ${row.contacted_by} (${row.contact_channel}), ${minutes} min after enquiry, ${inTime} target.`);
  }

  async opted_out(row) {
    await this.request('PATCH', `tasks?id=eq.${idFor(row.id, 'task')}`, { completed: true });
    await this.activity(row, 'opted_out', 'Contact opted out. Do not call or message.');
  }
}
