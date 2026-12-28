import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from '../src/config.js';
import { draftMessage, normalisePhone, parseLead, scoreLead } from '../src/intake.js';
import { responseDue } from '../src/sla.js';
import { Store } from '../src/store.js';
import { Cmmid } from '../src/cmmid.js';
import { createServer } from '../src/server.js';
import { alertOnce, syncOnce } from '../src/jobs.js';

const env = { STAFF_USERS: 'Asha:correct-horse-battery', PRIVACY_CONTACT: 'privacy@example.com' };
const config = loadConfig(env);
const form = {
  student_name: 'Test Student', filled_by: 'parent', parent_name: 'Test Parent', phone: '+91 98765 43210',
  course: 'engineering', help: 'full', class_year: '12', board: 'CBSE', exam: 'JEE Main registered', city: 'Lucknow',
  preferred_cities: 'Pune', budget_lakh: '12', timeline: 'now', consent: 'yes',
};
const lead = (over = {}) => {
  const r = parseLead({ ...form, ...over });
  assert.equal(r.errors, null);
  return r.lead;
};
const newStore = () => new Store(':memory:', config.sla);
const quiet = () => {};
const ist = (s) => Date.parse(`${s}+05:30`);

test('config refuses weak or missing staff logins and half-set CMMID', () => {
  assert.throws(() => loadConfig({ PRIVACY_CONTACT: 'x' }), /STAFF_USERS/);
  assert.throws(() => loadConfig({ ...env, STAFF_USERS: 'a:short' }), /12\+/);
  assert.throws(() => loadConfig({ ...env, CMMID_URL: 'https://x' }), /all four/);
});

test('phone numbers', () => {
  for (const p of ['9876543210', '09876543210', '+91 98765-43210', '00919876543210', '919876543210']) assert.equal(normalisePhone(p), '919876543210');
  assert.equal(normalisePhone('9198765432'), '919198765432');
  for (const p of ['', '12345', '5876543210', '+1 415 555 0100']) assert.equal(normalisePhone(p), null);
});

test('consent is mandatory and under-18s must go through a parent', () => {
  assert.ok(parseLead({ ...form, consent: undefined }).errors.consent);
  assert.ok(parseLead({ ...form, filled_by: 'student' }).errors.is_adult);
  assert.equal(parseLead({ ...form, filled_by: 'student', is_adult: 'yes' }).errors, null);
  assert.ok(parseLead({ ...form, course: 'constructor' }).errors.course);
});

test('score follows playbook weights and reaches 100 only after a fast reply', () => {
  assert.equal(scoreLead(lead()).total, 90);
  assert.equal(scoreLead(lead(), { repliedWithinMs: 1000 }).total, 100);
  assert.ok(scoreLead(lead({ help: 'info', budget_lakh: '', timeline: '' })).total < 60);
});

test('draft asks only for missing details', () => {
  assert.doesNotMatch(draftMessage(lead(), 'Asha'), /Please share/);
  assert.match(draftMessage(lead({ exam: '', preferred_cities: '' }), 'Asha'), /Please share exam status and preferred city\./);
});

test('deadline counts staffed time only', () => {
  const due = (s) => responseDue(ist(s), config.sla);
  assert.equal(due('2026-12-28T11:00:00'), ist('2026-12-28T11:15:00')); // Monday
  assert.equal(due('2026-12-28T07:00:00'), ist('2026-12-28T10:15:00'));
  assert.equal(due('2026-12-28T18:55:00'), ist('2026-12-29T10:10:00'));
  assert.equal(due('2027-01-02T20:00:00'), ist('2027-01-04T10:15:00')); // Saturday night to Monday
});

test('repeat enquiries merge, siblings do not', () => {
  const s = newStore();
  const a = s.add(lead());
  assert.deepEqual(s.add(lead({ student_name: 'test  STUDENT' })), { id: a.id, duplicate: true });
  assert.equal(s.add(lead({ student_name: 'Sibling' })).duplicate, false);
  assert.equal(s.get(a.id).repeats, 1);
});

test('nothing counts as sent without approval; opt-out blocks every lead on that number', () => {
  const s = newStore();
  const { id } = s.add(lead());
  const other = s.add(lead({ student_name: 'Sibling' })).id;
  assert.match(s.act(id, 'sent', 'Asha'), /Approve/);
  assert.match(s.act(id, 'approve', 'Asha', { message: 'Hi' }), /STOP/);
  assert.equal(s.act(id, 'approve', 'Asha', { message: 'Hi. Reply STOP to opt out.' }), null);
  assert.equal(s.get(id).contacted_at, null);
  assert.equal(s.act(id, 'sent', 'Asha'), null);
  assert.equal(s.stats().onTimePct, 100);
  assert.equal(s.act(id, 'replied', 'Asha'), null);
  assert.equal(s.get(id).score, 100);
  assert.equal(s.act(id, 'optout', 'Asha'), null);
  assert.match(s.act(other, 'approve', 'Asha', { message: 'STOP' }), /opted out/);
});

test('overdue leads alert once, without personal data, and retry if the webhook fails', async () => {
  const s = newStore();
  s.add(lead(), Date.now() - 7 * 86_400_000);
  const cfg = { ...config, alertWebhook: 'https://hooks.example/x' };
  const sent = [];
  let ok = false;
  const f = async (_u, o) => { sent.push(o.body); return { ok, status: 500 }; };
  await alertOnce(s, cfg, f, quiet);
  ok = true;
  await alertOnce(s, cfg, f, quiet);
  await alertOnce(s, cfg, f, quiet);
  assert.equal(sent.length, 2);
  assert.doesNotMatch(sent[0], /Test Student|Test Parent|98765/);
});

test('daily backup is a usable copy and old ones are pruned', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'cm27-'));
  t.after(() => rmSync(dir, { recursive: true }));
  const s = newStore();
  const { id } = s.add(lead());
  const day = (n) => ist('2026-12-28T12:00:00') + n * 86_400_000;
  const file = s.backup(dir, day(0), 2);
  assert.equal(s.backup(dir, day(0), 2), null);
  assert.equal(new Store(file, config.sla).get(id).lead.studentName, 'Test Student');
  s.backup(dir, day(1), 2);
  s.backup(dir, day(2), 2);
  assert.deepEqual(readdirSync(dir).filter((f) => f.endsWith('.db')), ['intake-2026-12-29.db', 'intake-2026-12-30.db']);
});

// A stand-in for CMMID's REST API: ignores duplicate ids, applies eq filters.
function fakeCmmid() {
  const db = { students: new Map(), parents: new Map(), tasks: new Map(), activities: new Map() };
  const state = { db, failOn: null, signIns: 0, expire: false };
  state.fetch = async (u, o) => {
    const url = new URL(u);
    if (url.pathname.startsWith('/auth/')) {
      state.signIns++;
      return { ok: true, status: 200, json: async () => ({ access_token: `t${state.signIns}` }) };
    }
    if (state.expire) { state.expire = false; return { ok: false, status: 401 }; }
    const table = url.pathname.split('/').pop();
    if (state.failOn === table) return { ok: false, status: 503 };
    const body = JSON.parse(o.body);
    if (o.method === 'POST') { if (!db[table].has(body.id)) db[table].set(body.id, body); }
    else for (const row of db[table].values()) {
      if ([...url.searchParams].every(([k, v]) => `eq.${row[k]}` === v)) Object.assign(row, body);
    }
    return { ok: true, status: 200 };
  };
  return state;
}
const client = (f) => new Cmmid({ url: 'https://cmmid.example', key: 'k', email: 'e', password: 'p' }, f.fetch);

test('CMMID sync survives a mid-way failure and an expired session without duplicates', async () => {
  const s = newStore();
  const f = fakeCmmid();
  const c = client(f);
  const { id } = s.add(lead());
  f.failOn = 'tasks';
  await syncOnce(s, c, quiet);
  assert.equal(s.get(id).unsynced, 1);
  assert.match(s.get(id).sync_error, /tasks failed \(HTTP 503\)/);
  s.act(id, 'called', 'Asha');
  await syncOnce(s, c, quiet); // backing off: the contact update must wait for the create
  assert.equal(f.db.students.get(id).lead_status, 'new');

  f.failOn = null;
  f.expire = true;
  s.db.exec('UPDATE outbox SET next_at = 0');
  await syncOnce(s, c, quiet);
  await syncOnce(s, c, quiet);
  assert.equal(s.get(id).unsynced, 0);
  assert.equal(f.signIns, 2);
  for (const [t, n] of [['students', 1], ['parents', 1], ['tasks', 1], ['activities', 2]]) assert.equal(f.db[t].size, n, t);
  const st = f.db.students.get(id);
  assert.equal(st.lead_status, 'contacted');
  assert.equal(st.budget, 1_200_000);
  assert.equal(st.admission_probability, null);
  assert.equal(st.category, null);
  assert.match(st.notes, /Consent: .* IST by parent/);
});

test('sync never overwrites a status a counsellor already set', async () => {
  const s = newStore();
  const f = fakeCmmid();
  const { id } = s.add(lead());
  await syncOnce(s, client(f), quiet);
  f.db.students.get(id).lead_status = 'hot';
  s.act(id, 'called', 'Asha');
  await syncOnce(s, client(f), quiet);
  assert.equal(f.db.students.get(id).lead_status, 'hot');
});

test('web: form to board, with auth, cross-site and injection checks', async (t) => {
  const s = newStore();
  const server = createServer({ store: s, config });
  await new Promise((r) => server.listen(0, r));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (path, body, headers = {}) => fetch(base + path, { method: 'POST', body: new URLSearchParams(body), headers, redirect: 'manual' });
  const auth = { authorization: `Basic ${btoa('Asha:correct-horse-battery')}` };

  const bad = await post('/enquiry', { ...form, consent: '', city: '"><script>x' });
  assert.equal(bad.status, 422);
  assert.doesNotMatch(await bad.text(), /<script>/);
  assert.equal((await post('/enquiry', { ...form, website: 'spam' })).status, 303);
  assert.equal(s.list().length, 0);

  assert.equal((await post('/enquiry', { ...form, student_name: '<b>Eve</b>' })).status, 303);
  const { id } = s.list()[0];
  assert.equal((await fetch(`${base}/board`)).status, 401);
  assert.equal((await fetch(`${base}/board`, { headers: { authorization: `Basic ${btoa('Nobody:')}` } })).status, 401);
  assert.doesNotMatch(await (await fetch(`${base}/board`, { headers: auth })).text(), /<b>Eve/);

  assert.equal((await post(`/leads/${id}/called`, {})).status, 401);
  assert.equal((await post(`/leads/${id}/called`, {}, auth)).status, 403);
  assert.equal((await post(`/leads/${id}/called`, {}, { ...auth, origin: 'https://evil.example' })).status, 403);
  assert.equal((await post(`/leads/${id}/called`, {}, { ...auth, origin: base })).status, 303);
  assert.equal(s.get(id).contacted_by, 'Asha');

  assert.equal((await post('/enquiry', { ...form, city: 'x'.repeat(20_000) })).status, 413);
  let last;
  for (let i = 0; i < 10; i++) last = await post('/enquiry', form);
  assert.equal(last.status, 429);
});
