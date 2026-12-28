export const COURSES = {
  engineering: 'Engineering',
  medical: 'Medical (MBBS, BDS, AYUSH)',
  management: 'Management',
  law: 'Law',
  design: 'Design',
  other: 'Other',
};
export const HELP = { info: 'General information', shortlist: 'A college shortlist', full: 'Full counselling support' };
export const TIMELINE = { now: 'Within 1 month', soon: 'In 1 to 3 months', later: 'Later' };
export const CLASSES = { 11: 'Class 11', 12: 'Class 12', pass: '12th pass-out', other: 'Other' };

// Change the version whenever the wording changes: it is stored with every lead.
export const CONSENT = {
  version: '2026-12-28',
  text: 'I agree that College Mantra may store these details and contact me by phone and WhatsApp about this admission enquiry. If the student is under 18, I am their parent or legal guardian and I give this consent for them. I can withdraw at any time by replying STOP.',
};

const text = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max) || null;
const pick = (v, options) => (typeof v === 'string' && Object.hasOwn(options, v) ? v : null);

export function normalisePhone(v) {
  const digits = String(v ?? '').replace(/\D/g, '').replace(/^(?:0091|91(?=\d{10}$)|0(?=\d{10}$))/, '');
  return /^[6-9]\d{9}$/.test(digits) ? '91' + digits : null;
}

export function parseLead(body) {
  const errors = {};
  const lead = {
    studentName: text(body.student_name, 100),
    filledBy: pick(body.filled_by, { parent: 1, student: 1 }),
    parentName: text(body.parent_name, 100),
    phone: normalisePhone(body.phone),
    city: text(body.city, 80),
    classYear: pick(body.class_year, CLASSES),
    board: text(body.board, 60),
    course: pick(body.course, COURSES),
    exam: text(body.exam, 120),
    neetScore: null,
    budgetLakh: null,
    preferredCities: text(body.preferred_cities, 200),
    help: pick(body.help, HELP),
    timeline: pick(body.timeline, TIMELINE),
    source: text(body.source, 60) ?? 'Website',
  };
  if (!lead.studentName) errors.student_name = 'Enter the student’s name.';
  if (!lead.filledBy) errors.filled_by = 'Tell us who is filling this form.';
  if (lead.filledBy === 'parent' && !lead.parentName) errors.parent_name = 'Enter your name.';
  if (!lead.phone) errors.phone = 'Enter a 10-digit Indian mobile number.';
  if (!lead.course) errors.course = 'Choose a course.';
  if (!lead.help) errors.help = 'Choose what you need.';

  if (lead.filledBy === 'student' && body.is_adult !== 'yes') {
    errors.is_adult = 'If you are under 18, please ask a parent or guardian to fill this form.';
  }
  if (body.consent !== 'yes') errors.consent = 'We need your consent before we can contact you.';

  if (text(body.budget_lakh, 20)) {
    const n = Number(body.budget_lakh);
    if (n > 0 && n <= 500) lead.budgetLakh = n;
    else errors.budget_lakh = 'Enter the budget in lakh, for example 8.';
  }
  if (lead.course === 'medical' && text(body.neet_score, 10)) {
    const n = Number(body.neet_score);
    if (Number.isInteger(n) && n >= -180 && n <= 720) lead.neetScore = n;
    else errors.neet_score = 'Enter a NEET score up to 720.';
  }
  return { lead, errors: Object.keys(errors).length ? errors : null };
}

// Order in which a counsellor should call. It says nothing about admission chances.
// The weights come from the 2027 playbook; the points inside each weight are starting assumptions.
export function scoreLead(lead, { repliedWithinMs = null } = {}) {
  const details = [lead.city, lead.classYear, lead.board, lead.exam ?? lead.neetScore, lead.budgetLakh, lead.preferredCities, lead.timeline];
  const b = lead.budgetLakh ?? 0;
  const parts = {
    intent: { full: 25, shortlist: 18, info: 8 }[lead.help] ?? 0,
    completeness: Math.round((20 * details.filter((d) => d != null).length) / details.length),
    budget: b >= 10 ? 20 : b >= 4 ? 14 : b > 0 ? 8 : 0,
    decisionMaker: lead.filledBy === 'parent' ? 15 : lead.parentName ? 8 : 5,
    timeline: { now: 10, soon: 6, later: 2 }[lead.timeline] ?? 0,
    responsiveness: repliedWithinMs == null ? 0 : repliedWithinMs <= 86_400_000 ? 10 : 5,
  };
  return { total: Object.values(parts).reduce((a, n) => a + n, 0), parts };
}

export function draftMessage(lead, advisor) {
  const missing = [
    !lead.classYear && 'the student’s class/year',
    !lead.exam && lead.neetScore == null && 'exam status',
    !lead.preferredCities && 'preferred city',
  ].filter(Boolean);
  const list = missing.length > 1 ? `${missing.slice(0, -1).join(', ')} and ${missing.at(-1)}` : missing[0];
  const course = lead.course === 'other' ? 'college admission' : `${COURSES[lead.course].replace(/ \(.*/, '')} admission`;
  return [
    `Hello ${lead.filledBy === 'parent' ? lead.parentName : lead.studentName}, this is ${advisor} from College Mantra.`,
    `We received your enquiry for ${course}.`,
    list && `Please share ${list}.`,
    'We will review eligibility before suggesting colleges. Reply STOP to opt out.',
  ].filter(Boolean).join(' ');
}
