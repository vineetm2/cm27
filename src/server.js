import http from 'node:http';
import { createHash, timingSafeEqual } from 'node:crypto';
import { parseLead } from './intake.js';
import { boardPage, formPage, messagePage, thanksPage } from './views.js';

const MAX_BODY = 16 * 1024;
const LIMIT = 10; // enquiries per address per 10 minutes
const WINDOW = 600_000;
const hash = (s) => createHash('sha256').update(s).digest();

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > MAX_BODY) return null;
    chunks.push(c);
  }
  return Object.fromEntries(new URLSearchParams(Buffer.concat(chunks).toString('utf8')));
}

export function createServer({ store, config }) {
  const hits = new Map();

  const limited = (req) => {
    // The last entry is the one our own proxy added; earlier ones can be forged.
    const forwarded = config.trustProxy && req.headers['x-forwarded-for']?.split(',').at(-1).trim();
    const ip = forwarded || req.socket.remoteAddress;
    const now = Date.now();
    if (hits.size > 5000) for (const [k, v] of hits) if (v.until < now) hits.delete(k);
    const h = hits.get(ip);
    if (!h || h.until < now) { hits.set(ip, { n: 1, until: now + WINDOW }); return false; }
    return ++h.n > LIMIT;
  };

  const staffUser = (req) => {
    const [scheme, value] = (req.headers.authorization ?? '').split(' ');
    if (scheme !== 'Basic' || !value) return null;
    const pair = Buffer.from(value, 'base64').toString('utf8');
    const i = pair.indexOf(':');
    const name = pair.slice(0, i);
    const expected = config.staff.get(name);
    const match = timingSafeEqual(hash(pair.slice(i + 1)), hash(expected ?? ''));
    return expected && match ? name : null;
  };

  const handle = async (req, res) => {
    const send = (status, html, headers = {}) => {
      res.writeHead(status, {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-store',
        'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
        'referrer-policy': 'same-origin',
        'x-content-type-options': 'nosniff',
        ...headers,
      });
      res.end(html);
    };
    const url = new URL(req.url, 'http://localhost');
    const route = `${req.method} ${url.pathname}`;

    if (route === 'GET /') return send(200, formPage({ config, source: url.searchParams.get('utm_source') ?? '' }));
    if (route === 'GET /thanks') return send(200, thanksPage());
    if (route === 'GET /health') return send(200, 'ok');

    if (route === 'POST /enquiry') {
      if (limited(req)) return send(429, messagePage('Too many enquiries', 'Please wait 10 minutes and try again.'));
      const body = await readBody(req);
      if (!body) return send(413, messagePage('Enquiry too long', 'Please shorten your answers.'), { connection: 'close' });
      if (!body.website) { // a filled hidden field means a bot: pretend it worked
        const { lead, errors } = parseLead(body);
        if (errors) return send(422, formPage({ config, values: body, errors }));
        store.add(lead);
      }
      return send(303, '', { location: '/thanks' });
    }

    const action = /^\/leads\/([0-9a-f-]{36})\/(approve|sent|called|replied|optout)$/.exec(url.pathname);
    if (url.pathname === '/board' || action) {
      const user = staffUser(req);
      if (!user) return send(401, messagePage('Sign in', 'Staff only.'), { 'www-authenticate': 'Basic realm="College Mantra staff", charset="UTF-8"' });
      if (route === 'GET /board') return send(200, boardPage({ rows: store.list(), stats: store.stats(), user, config }));
      if (req.method === 'POST' && action) {
        // Browsers resend Basic credentials on cross-site posts, so check where the post came from.
        let from = null;
        try { from = new URL(req.headers.origin).host; } catch { /* missing or invalid */ }
        if (from !== req.headers.host) return send(403, messagePage('Blocked', 'This request did not come from the lead board.', '/board'));
        const body = await readBody(req);
        if (!body) return send(413, messagePage('Message too long', 'Please shorten it.', '/board'), { connection: 'close' });
        const problem = store.act(action[1], action[2], user, body);
        if (problem) return send(409, messagePage('Not done', problem, '/board'));
        return send(303, '', { location: `/board#${action[1]}` });
      }
    }
    return send(404, messagePage('Page not found', 'Check the address.'));
  };

  return http.createServer((req, res) => {
    handle(req, res).catch((e) => {
      console.error(`${req.method} request failed: ${e.message}`);
      if (!res.headersSent) res.writeHead(500);
      res.end('Something went wrong. Please try again.');
    });
  });
}
