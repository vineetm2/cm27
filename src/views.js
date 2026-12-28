import { CLASSES, CONSENT, COURSES, HELP, TIMELINE, draftMessage } from './intake.js';
import { istTime } from './sla.js';

export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const CSS = `
:root{--ink:#14213d;--muted:#5a6478;--line:#d5dae3;--bg:#f5f6f9;--card:#fff;--act:#17457a;--late:#b3261e;--ok:#1d6b3a}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.5 system-ui,sans-serif}
main{max-width:640px;margin:0 auto;padding:24px 16px 64px}main.wide{max-width:960px}
h1{font-size:26px;line-height:1.25;margin:0 0 8px}h2{font-size:18px;margin:0}p{margin:0 0 12px}.muted{color:var(--muted);font-size:14px}
label,legend{font-weight:600;display:block;padding:0;margin-bottom:4px}label.opt,label.check{font-weight:400}
fieldset{border:0;padding:0;margin:0 0 18px;min-width:0}.f{margin-bottom:18px}
input:not([type=radio],[type=checkbox]),select,textarea{width:100%;font:inherit;color:inherit;background:var(--card);padding:10px;border:1px solid #8a93a5;border-radius:6px}
.opt,.check{display:flex;gap:10px;align-items:flex-start;padding:6px 0;margin:0}.opt input,.check input{width:20px;height:20px;margin:2px 0 0;flex:none}
button,.btn{font:inherit;font-weight:600;padding:10px 16px;border-radius:6px;border:1px solid var(--act);background:var(--act);color:#fff;cursor:pointer;text-decoration:none;display:inline-block}
button.alt{background:var(--card);color:var(--act)}button.stop{background:var(--card);color:var(--late);border-color:var(--late)}
:focus-visible{outline:3px solid #e29a00;outline-offset:2px}
.err{color:var(--late);font-size:14px;font-weight:600}.box{border-left:4px solid var(--late);background:var(--card);padding:12px 16px;margin-bottom:18px}
.hp{position:absolute;left:-9999px}
.lead{background:var(--card);border:1px solid var(--line);border-radius:8px;padding:16px;margin-bottom:14px}.lead.late{border-left:5px solid var(--late)}
.top{display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap}.late-t{color:var(--late);font-weight:700}.ok-t{color:var(--ok);font-weight:700}
.row{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}.row form{margin:0}.nums{display:flex;gap:28px;flex-wrap:wrap;margin:14px 0 20px}.nums b{display:block;font-size:24px}
`;

const page = (title, body, { wide = false } = {}) => `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><style>${CSS}</style></head><body><main${wide ? ' class="wide"' : ''}>${body}</main></body></html>`;

export function formPage({ config, values = {}, errors = null, source = '' }) {
  const err = (n) => (errors?.[n] ? `<div class="err" id="${n}-e">${esc(errors[n])}</div>` : '');
  const aria = (n) => (errors?.[n] ? ` aria-invalid="true" aria-describedby="${n}-e"` : '');
  const input = (n, label, attrs = '') => `<div class="f"><label for="${n}">${label}</label><input id="${n}" name="${n}" value="${esc(values[n])}" ${attrs}${aria(n)}>${err(n)}</div>`;
  const select = (n, label, options) => `<div class="f"><label for="${n}">${label}</label><select id="${n}" name="${n}"${aria(n)}><option value="">Choose</option>${
    Object.entries(options).map(([k, v]) => `<option value="${k}"${values[n] === k ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select>${err(n)}</div>`;
  const checked = (n, v) => (values[n] === v ? ' checked' : '');

  return page('Admission enquiry | College Mantra', `
<h1>Get help with college admission</h1>
<p>Tell us about the student. A counsellor will reply on WhatsApp or by phone.</p>
${errors ? '<div class="box" role="alert">Please fix the marked answers below. Nothing has been sent yet.</div>' : ''}
<form method="post" action="/enquiry" novalidate>
<fieldset><legend>Who is filling this form?</legend>
<label class="opt"><input type="radio" name="filled_by" value="parent"${checked('filled_by', 'parent')}>Parent or guardian</label>
<label class="opt"><input type="radio" name="filled_by" value="student"${checked('filled_by', 'student')}>Student, aged 18 or over</label>${err('filled_by')}</fieldset>
${input('student_name', 'Student’s name', 'maxlength="100"')}
${input('parent_name', 'Parent or guardian’s name', 'maxlength="100"')}
${input('phone', 'Your WhatsApp number', 'type="tel" autocomplete="tel" inputmode="tel"')}
${select('course', 'Course', COURSES)}
${select('help', 'What do you need?', HELP)}
<h2 class="f">Optional details</h2>
${select('class_year', 'Class or year', CLASSES)}
${input('board', 'Board', 'maxlength="60" placeholder="CBSE, ICSE, UP Board"')}
${input('exam', 'Entrance exam and status', 'maxlength="120" placeholder="JEE Main, registered"')}
${input('neet_score', 'NEET score, for medical courses', 'inputmode="numeric"')}
${input('city', 'City you live in', 'maxlength="80"')}
${input('preferred_cities', 'Preferred cities for college', 'maxlength="200"')}
${input('budget_lakh', 'Total college budget, in ₹ lakh', 'inputmode="decimal"')}
${select('timeline', 'When do you need to decide?', TIMELINE)}
<div class="hp" aria-hidden="true"><label for="website">Leave this empty</label><input id="website" name="website" tabindex="-1" autocomplete="off"></div>
<input type="hidden" name="source" value="${esc(values.source ?? source)}">
<div class="f"><label class="check"><input type="checkbox" name="is_adult" value="yes"${checked('is_adult', 'yes')}>I am the student and I am 18 or over</label>${err('is_adult')}
<label class="check"><input type="checkbox" name="consent" value="yes"${checked('consent', 'yes')}><span>${esc(CONSENT.text)}</span></label>${err('consent')}</div>
<button>Send enquiry</button>
</form>
<p class="muted" style="margin-top:24px">College Mantra does not guarantee admission, seats or scholarships. College fees are paid directly to the college. Never share passwords, OTPs or payment PINs with anyone. To see, correct or delete your details, or to complain, contact ${esc(config.privacyContact)}.</p>`);
}

export const thanksPage = () => page('Enquiry received | College Mantra', `<h1>We have your enquiry</h1>
<p>A counsellor will contact you on the number you gave during working hours. We review eligibility before suggesting any college.</p>`);

export const messagePage = (title, text, back = '/') => page(title, `<h1>${esc(title)}</h1><p>${esc(text)}</p><p><a href="${back}">Go back</a></p>`);

function leadCard(r, user, now) {
  const l = r.lead;
  const late = !r.contacted_at && !r.opted_out_at && r.due_at < now;
  const mins = Math.round(Math.abs(r.due_at - now) / 60_000);
  const span = mins < 120 ? `${mins} min` : `${Math.round(mins / 60)} h`;
  const status = r.opted_out_at ? '<span class="late-t">Opted out. Do not contact</span>'
    : r.contacted_at ? `<span class="${r.contacted_at <= r.due_at ? 'ok-t">Answered in time' : 'late-t">Answered late'}</span>`
    : late ? `<span class="late-t">Overdue by ${span}</span>` : `<span>Reply due in ${span}</span>`;
  const facts = [l.classYear && CLASSES[l.classYear], l.board, l.exam, l.neetScore != null && `NEET ${l.neetScore}`, l.city && `Lives in ${l.city}`,
    l.preferredCities && `Wants ${l.preferredCities}`, l.budgetLakh && `₹${l.budgetLakh} lakh`, l.timeline && TIMELINE[l.timeline]].filter(Boolean);
  const btn = (action, label, cls = 'alt') => `<form method="post" action="/leads/${r.id}/${action}"><button class="${cls}">${label}</button></form>`;

  let actions = '';
  if (!r.opted_out_at) {
    if (!r.contacted_at) {
      actions += `<form method="post" action="/leads/${r.id}/approve" style="margin-top:12px"><label for="m-${r.id}">WhatsApp reply</label>
<textarea id="m-${r.id}" name="message" rows="4">${esc(r.message ?? draftMessage(l, user))}</textarea>
<div class="row"><button${r.approved_at ? ' class="alt"' : ''}>${r.approved_at ? 'Save and approve again' : 'Approve message'}</button></div></form>`;
      if (r.approved_at) {
        actions += `<div class="row"><a class="btn" target="_blank" rel="noopener noreferrer" href="https://wa.me/${r.phone}?text=${encodeURIComponent(r.message)}">Open in WhatsApp</a>${btn('sent', 'I sent it')}</div>
<p class="muted">Approved by ${esc(r.approved_by)}. The timer stops when you confirm it was sent.</p>`;
      }
    }
    actions += `<div class="row">${r.contacted_at ? '' : btn('called', 'I called them')}${r.contacted_at && !r.replied_at ? btn('replied', 'They replied') : ''}${btn('optout', 'They opted out', 'stop')}</div>`;
  }
  const p = r.parts;
  return `<article class="lead${late ? ' late' : ''}" id="${r.id}"><div class="top"><h2>${esc(l.studentName)}</h2>${status}</div>
<p>${esc(COURSES[l.course])} · ${esc(HELP[l.help])}${l.course === 'medical' ? ' · <span class="late-t">Medical workflow</span>' : ''}<br>
+${esc(r.phone)} (${l.filledBy === 'parent' ? `parent, ${esc(l.parentName)}` : 'student'})</p>
<p class="muted">${facts.map(esc).join(' · ') || 'No optional details given'}<br>
Priority ${r.score}/100: intent ${p.intent}, details ${p.completeness}, budget ${p.budget}, decision maker ${p.decisionMaker}, timeline ${p.timeline}, response ${p.responsiveness}<br>
Received ${istTime(r.created_at)} IST from ${esc(l.source)}. Consent recorded.${r.repeats ? ` Enquired again ${r.repeats}×.` : ''}${r.unsynced ? ` Not yet in CMMID${r.sync_error ? `: ${esc(r.sync_error)}` : ''}.` : ''}</p>${actions}</article>`;
}

export function boardPage({ rows, stats, user, config, now = Date.now() }) {
  return page('Lead board | College Mantra', `<h1>Lead board</h1>
<p class="muted">Signed in as ${esc(user)}. Priority sets call order. It is not an admission chance.${config.cmmid ? '' : ' CMMID sync is off, so leads are only stored here.'}</p>
<div class="nums"><div><b>${stats.waiting}</b>waiting</div><div><b>${stats.overdue}</b>overdue</div><div><b>${stats.onTimePct == null ? 'None yet' : `${stats.onTimePct}%`}</b>answered in ${config.sla.minutes} staffed min</div></div>
<p><a href="/board">Refresh</a></p>
${rows.map((r) => leadCard(r, user, now)).join('') || '<p>No leads yet. New enquiries from the form appear here.</p>'}`, { wide: true });
}
