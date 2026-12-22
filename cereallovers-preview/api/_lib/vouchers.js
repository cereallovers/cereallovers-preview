// Gift vouchers: the page behind the QR (www.cereallovers.lu/bon/CL-XXXX-XXXX).
// Anyone who scans sees whether the voucher is valid. The team (logged in once per phone with a
// 6-digit code sent by email) also sees who gave it, and gets the buttons: activate once paid,
// use it (once, for good), block it.
// Everything takes its tools (store, send, clock, settings) as arguments, so it runs the same on
// Vercel and in the local tests (tools/vouchers/test.mjs).
import crypto from 'node:crypto';
import { roster } from './team.js';

export const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';    // no 0/O, 1/I/L
import { reserveGet, reservePost, bookedRow, teamSaturdays, saturdayEn } from './booking.js';
const CODE_RE = /^CL-[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$/;
const DAY = 864e5, MIN = 6e4;
const COOKIE = 'cl_team';
const TZ = 'Europe/Luxembourg';

const DEFAULT_TEAM = 'ivana.thill@cereallovers.lu,laura.lefevre@cereallovers.lu,jordan.pompey@cereallovers.lu,jocelyne.rasoanjanahary@cereallovers.lu,hello@cereallovers.lu';
const NAMES = {
  'ivana.thill@cereallovers.lu': 'Ivana',
  'laura.lefevre@cereallovers.lu': 'Laura',
  'jordan.pompey@cereallovers.lu': 'Jordan',
  'jocelyne.rasoanjanahary@cereallovers.lu': 'Josy',      // Josy = Jocelyne, the manager (Ivana, 16 Dec 2026)
  'hello@cereallovers.lu': 'Raoul',            // hello@ is Raoul (Ivana, 14 Dec 2026)
};
// a preview starts with the whole team: its mail goes to Ivana, only login codes reach each person (team.js guardMail)
const PREVIEW_TEAM = 'ivana.thill@cereallovers.lu,laura.lefevre@cereallovers.lu,jordan.pompey@cereallovers.lu,jocelyne.rasoanjanahary@cereallovers.lu,hello@cereallovers.lu';

export function settings(env = process.env) {
  const prod = env.VERCEL_ENV === 'production';
  const list = (s) => String(s || '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
  return {
    live: prod,
    // the first team list; after that the list lives in storage (team.js)
    team: list(env.VOUCHER_TEAM || (prod ? DEFAULT_TEAM : PREVIEW_TEAM)),
    admins: list(env.VOUCHER_ADMINS || 'ivana.thill@cereallovers.lu,jocelyne.rasoanjanahary@cereallovers.lu,hello@cereallovers.lu'),
    secret: env.LEAD_SECRET || '',
    cron: env.CRON_SECRET || '',
    from: env.MAIL_FROM_VOUCHERS || 'Cereal Lovers <bons@cereallovers.lu>',
    base: (env.PUBLIC_BASE_URL || (prod ? 'https://www.cereallovers.lu' : env.VERCEL_BRANCH_URL ? 'https://' + env.VERCEL_BRANCH_URL : '')).replace(/\/$/, ''),
    // previews sit behind the Vercel login; the test email's link carries the bypass so it opens on a phone
    bypass: env.VERCEL_ENV === 'preview' ? (env.VERCEL_AUTOMATION_BYPASS_SECRET || '') : '',
  };
}

// ---------- codes ----------
export function normalize(input) {
  let s = String(input || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (/^[A-Z0-9]{8}$/.test(s)) s = 'CL' + s;   // clients often type only what comes after "CL-" (Ivana, 17 Dec 2026)
  if (!/^CL[A-Z0-9]{8}$/.test(s)) return '';
  const c = `CL-${s.slice(2, 6)}-${s.slice(6)}`;
  return CODE_RE.test(c) ? c : '';
}
// every voucher code found in a pasted text (the CSV, an email, one per line...)
// what a client reads when a typed code is wrong
export const BAD_SHAPE = 'This doesn’t look like a voucher code. It looks like CL-7K3M-Q9TX.';
export const NOT_FOUND = 'We can’t find this code. Check each character: CL, then 8 letters or numbers (never 0, O, 1, I or L).';
export function extractCodes(text) {
  return [...String(text || '').matchAll(/\bCL[\s-]?[A-Z0-9]{4}[\s-]?[A-Z0-9]{4}\b/gi)].map((m) => m[0]);
}
export function newCode() {
  let s = '';
  for (let i = 0; i < 8; i++) s += ALPHABET[crypto.randomInt(ALPHABET.length)];
  return `CL-${s.slice(0, 4)}-${s.slice(4)}`;
}

// ---------- dates, in Luxembourg ----------
const fmt = (o) => new Intl.DateTimeFormat('fr-FR', { timeZone: TZ, ...o });
export const jour = (ms) => fmt({ day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(Number(ms)));
export const court = (ms) => fmt({ day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(Number(ms)));
export const heure = (ms) => fmt({ hour: '2-digit', minute: '2-digit' }).format(new Date(Number(ms)));
export const quand = (ms) => jour(ms) + ' à ' + heure(ms);
// for the pages and emails a client sees: English only (Ivana, 22 Dec 2026). The team's side stays French.
export const dayEn = (ms) => new Intl.DateTimeFormat('en-GB', { timeZone: TZ, day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(Number(ms)));
// "1 cours barista Hobby · 175 €" is how the team's side saves it
export const valueEn = (s) => String(s || '').replace(/(\d+) cours barista Hobby/i, '$1 Hobby barista course').replace(/(\d+) cours Hobby/i, '$1 Hobby course');
export function ymd(ms) {
  const p = Object.fromEntries(fmt({ year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(Number(ms))).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}
// a voucher is valid 3 months, to the end of that month (Raoul and Ivana, 13 Dec 2026):
// paid 13 Dec -> 31 March, paid 30 Nov -> 28 Feb. Change this one number to change it everywhere.
export const VALID_MONTHS = 3;
export function validEnd(paidOn) {
  const [y, m] = String(paidOn).split('-').map(Number);
  return new Date(Date.UTC(y, m + VALID_MONTHS, 0)).toISOString().slice(0, 10);   // day 0 = the last day of the month before
}
export const validTo = (now) => validEnd(ymd(now));
// 'YYYY-MM-DD' -> the end of that day in Luxembourg (winter time is close enough for a voucher)
// 23:59:59 on that day in Luxembourg, winter (+01:00) or summer time (+02:00): 31 March stays 31 March
export function endOfDay(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s))) return 0;
  for (const off of ['+01:00', '+02:00']) {
    const t = Date.parse(s + 'T23:59:59' + off);
    if (Number.isFinite(t) && ymd(t) === s) return t;
  }
  return 0;
}

// ---------- the team: a 6-digit code by email, then a signed cookie on that phone ----------
const mac = (data, secret) => crypto.createHmac('sha256', secret).update(data).digest('base64url');
const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
export const nameOf = (email) => NAMES[email] || email.split('@')[0].replace(/^./, (c) => c.toUpperCase());

// email.expiry.issued.signature ("issued" lets an admin cut off older phones: roster "since")
export function makeSession(email, cfg, now, days = 90) {
  if (!cfg.secret) throw new Error('LEAD_SECRET missing');
  const p = Buffer.from(email).toString('base64url') + '.' + (now + days * DAY) + '.' + now;
  return p + '.' + mac('team:' + p, cfg.secret);
}
// list: the team roster from storage (team.js); without it, the settings' list
export function readSession(cookieHeader, cfg, now, list) {
  if (!cfg.secret) return null;
  const m = String(cookieHeader || '').match(new RegExp('(?:^|;\\s*)' + COOKIE + '=([^;]+)'));
  if (!m) return null;
  const parts = m[1].split('.');
  const sig = parts.pop(), [e, exp, iat = '0'] = parts;              // older cookies have no issue time
  if (!e || !exp || !sig || parts.length > 3 || !same(sig, mac('team:' + parts.join('.'), cfg.secret)) || Number(exp) < now) return null;
  const email = Buffer.from(e, 'base64url').toString();
  const who = list ? list.find((x) => x.email === email) : cfg.team.includes(email) && { email, name: nameOf(email), admin: cfg.admins.includes(email) };
  if (!who) return null;                                    // taken off the list = out, at once
  if (who.since && Number(iat) < Number(who.since)) return null;   // "log out everywhere", or removed and added again
  return { email, name: who.name, admin: Boolean(who.admin), color: who.color || '#7eb24f' };
}
const cookie = (value, maxAge) => `${COOKIE}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;
export const sessionCookie = (value) => cookie(value, 90 * 86400);
export const clearCookie = () => cookie('', 0);

// a new code does not cancel the ones before it: a slow e-mail makes people ask again, then type
// the first code they see (Jordan, 14 Dec). The last three codes each work for 15 minutes.
export async function saveLoginCode(store, cfg, email, code, now) {
  const o = await store.hgetall('login:' + email);
  await store.hset('login:' + email, { h: mac('login:' + email + ':' + code, cfg.secret), exp: now + 15 * MIN, h2: o.h || '', exp2: o.exp || 0, h3: o.h2 || '', exp3: o.exp2 || 0 });
  await store.expire('login:' + email, 15 * 60);
}
async function forgetLoginCodes(store, email) { for (const f of ['h', 'h2', 'h3']) await store.hdel('login:' + email, f); }

export async function requestLogin({ store, send, cfg, now, email, ip }) {
  email = String(email || '').trim().toLowerCase();
  if (!cfg.team.includes(email) || !cfg.secret) return { ok: true, sent: false };      // say nothing either way
  if ((await store.incrWindow('rl:mail:' + email, 3600)) > 5) return { ok: true, sent: false, limited: true };
  if (ip && (await store.incrWindow('rl:mailip:' + ip, 3600)) > 10) return { ok: true, sent: false, limited: true };
  const code = String(crypto.randomInt(0, 1e6)).padStart(6, '0');
  await saveLoginCode(store, cfg, email, code, now);
  let link = cfg.base ? cfg.base + '/bon/equipe?pour=' + encodeURIComponent(email) : '';
  if (link && cfg.bypass) link += '&x-vercel-protection-bypass=' + cfg.bypass + '&x-vercel-set-bypass-cookie=true';
  const m = loginEmail(nameOf(email), code, link);
  await send({ from: cfg.from, to: email, subject: m.subject, html: m.html, text: m.text });
  return { ok: true, sent: true, code };          // code returned for the tests only; the page never shows it
}
// known: the desk already found this person on the stored roster (members added later are not in the settings)
export async function checkLogin({ store, cfg, now, email, code, known = false, ip = '' }) {
  email = String(email || '').trim().toLowerCase();
  code = String(code || '').replace(/\D/g, '');
  if (!known && !cfg.team.includes(email)) return { ok: false };
  if (ip && (await store.incrWindow('rl:tryip:' + ip, 15 * 60)) > 12) return { ok: false, why: 'tries' };
  const r = await store.hgetall('login:' + email);
  const live = [['h', 'exp'], ['h2', 'exp2'], ['h3', 'exp3']].filter(([h, e]) => r[h] && Number(r[e]) >= now).map(([h]) => r[h]);
  if (!live.length) return { ok: false, why: 'expired' };
  if ((await store.incrWindow('rl:try:' + email, 15 * 60)) > 5) { await forgetLoginCodes(store, email); return { ok: false, why: 'tries' }; }
  const want = mac('login:' + email + ':' + code, cfg.secret);
  if (!live.some((h) => same(h, want))) return { ok: false, why: 'wrong' };
  await forgetLoginCodes(store, email);
  return { ok: true, session: makeSession(email, cfg, now) };
}

// ---------- the vouchers ----------
export async function getVoucher(store, code) {
  if (!code) return null;
  const v = await store.hgetall('v:' + code);
  return v.code ? v : null;
}
export function state(v, now) {
  if (!v) return 'unknown';
  if (v.usedAt) return 'used';
  if (v.blockedAt) return 'blocked';
  if (v.status === 'valid') return v.validUntil && Number(v.validUntil) < now ? 'expired' : 'valid';
  return 'unsold';
}
export async function logOp(store, now, who, op, code, extra = '') { return log(store, now, who, op, code, extra); }
async function log(store, now, who, op, code, extra = '') {
  await store.lpush('vlog', JSON.stringify({ at: now, who, op, code, extra }));
}

export async function importCodes({ store, now, codes, value, kind = 'course', batch = '', by = '' }) {
  const added = [], skipped = [], bad = [];
  let i = 0;
  for (const raw of codes) {
    if (!String(raw).trim()) continue;
    const c = normalize(raw);
    if (!c) { bad.push(String(raw).trim()); continue; }
    if (await getVoucher(store, c)) { skipped.push(c); continue; }
    await store.hset('v:' + c, { code: c, value, kind, batch, status: 'unsold', createdAt: now, createdBy: by });
    await store.zadd('vouchers', now + i++, c);
    added.push(c);
  }
  if (added.length) await log(store, now, by, 'import', '', added.length + ' codes');
  return { added, skipped, bad };
}
export async function generate({ store, now, n, value, kind, batch, by }) {
  const codes = new Set();
  n = Math.max(1, Math.min(50, Number(n) || 0));
  while (codes.size < n) { const c = newCode(); if (!(await getVoucher(store, c))) codes.add(c); }
  return importCodes({ store, now, codes: [...codes], value, kind, batch, by });
}
export async function activate({ store, now, code, from, until, by }) {
  const v = await getVoucher(store, code);
  const st = state(v, now);
  if (st !== 'unsold') return { ok: false, why: st, v };
  const end = endOfDay(until) || endOfDay(validTo(now));
  if (end < now) return { ok: false, why: 'date', v };
  if (!(await store.hsetnx('v:' + code, 'activatedAt', now))) return { ok: false, why: 'valid', v: await getVoucher(store, code) };
  await store.hset('v:' + code, { status: 'valid', from: String(from || '').trim().slice(0, 80), soldAt: now, validUntil: end, activatedBy: by });
  await log(store, now, by, 'activate', code);
  return { ok: true, v: await getVoucher(store, code) };
}
export async function useVoucher({ store, now, code, by }) {
  const v = await getVoucher(store, code);
  const st = state(v, now);
  if (st !== 'valid' && st !== 'expired') return { ok: false, why: st, v };
  if (!(await store.hsetnx('v:' + code, 'usedAt', now))) return { ok: false, why: 'used', v: await getVoucher(store, code) };   // two phones at once: only one wins
  await store.hset('v:' + code, { status: 'used', usedBy: by });
  await log(store, now, by, 'use', code);
  return { ok: true, v: await getVoucher(store, code) };
}
export async function block({ store, now, code, by, why = '' }) {
  const v = await getVoucher(store, code);
  const st = state(v, now);
  if (!['valid', 'expired', 'unsold'].includes(st)) return { ok: false, why: st, v };
  if (!(await store.hsetnx('v:' + code, 'blockedAt', now))) return { ok: false, why: 'blocked', v: await getVoucher(store, code) };
  await store.hset('v:' + code, { status: 'blocked', blockedBy: by, blockedWhy: String(why).slice(0, 200) });
  await log(store, now, by, 'block', code, why);
  return { ok: true, v: await getVoucher(store, code) };
}
export async function listVouchers(store) {
  const codes = await store.zrange('vouchers');
  return (await store.hgetallMany(codes.map((c) => 'v:' + c))).filter((v) => v.code);
}

// ---------- the request handler (api/bon.js calls this) ----------
export async function handle(request, d) {
  const url = new URL(request.url), q = url.searchParams;
  let code = q.get('code') || '', page = q.get('page') || '';
  if (!page && /^\/reserver\/?$/.test(url.pathname)) page = 'reserver';
  if (page === 'reserver') code = '';
  if (!code && !page) {
    const m = url.pathname.match(/^\/bon\/?([^/]*)$/);
    if (m && m[1] === 'equipe') page = 'equipe'; else if (m && m[1]) code = decodeURIComponent(m[1]); else page = 'home';
  }
  const me = readSession(request.headers.get('cookie'), d.cfg, d.now, await roster(d.store, d.cfg));
  const ip = (request.headers.get('x-real-ip') || request.headers.get('x-forwarded-for') || '').split(',')[0].trim();

  // the JSON door for scripts (import / list), behind the cron secret
  const auth = request.headers.get('authorization') || '';
  if (d.cfg.cron && same(auth, 'Bearer ' + d.cfg.cron)) return api(request, d, q);

  // the team desk (deskroutes.js) does the team's side: its pages, its buttons, the login
  if (d.desk) {
    if (request.method === 'POST') return d.desk(request);
    if (page === 'equipe') { const n = normalize(q.get('next')); return redirect(n ? '/equipe?next=' + encodeURIComponent('/bon/' + n) : '/equipe'); }
    if (me && code) { const c = normalize(code); if (c) return htmlRes(await d.deskVoucher(me, c, q)); }
  }
  if (request.method === 'POST') {
    if (!sameOrigin(request, url)) return htmlRes(errorPage('Please do this from our own site.'), 403);
    const f = new URLSearchParams(await request.text());
    if (f.get('op') === 'reserve') return reservePost(f, d, ip);   // the person who received the voucher books a Saturday
    return post(f, me, d, ip);
  }

  if (page === 'reserver') return reserveGet(q, d, ip);
  // a code typed in a box: go to its page
  if (page && q.get('code')) {
    const c = normalize(q.get('code'));
    return redirect(c ? '/bon/' + c : page === 'equipe' ? '/bon/equipe?bad=1' : '/bon?bad=1');
  }
  if (page === 'equipe' && !me && q.get('pour')) return htmlRes(codePage(String(q.get('pour')).trim().toLowerCase(), q.get('next')));
  if (page === 'equipe') return htmlRes(me ? await teamPage(me, d, q) : loginPage(q));
  if (page === 'home') return htmlRes(homePage(q.get('bad')));

  const c = normalize(code);
  if (!c) return htmlRes(unknownPage(code, me), 404);
  if (!me) {
    if (ip && (await d.store.incrWindow('rl:scan:' + ip, 600)) > 60) return htmlRes(errorPage('Too many checks. Try again in a few minutes.'), 429);
  }
  const v = await getVoucher(d.store, c);
  return htmlRes(me ? teamVoucherPage(v, c, me, d.now, q) : publicVoucherPage(v, c, d.now), v ? 200 : 404);
}

async function post(f, me, d, ip) {
  const op = f.get('op') || '';
  const c = normalize(f.get('code'));
  const back = (extra = '') => redirect('/bon/' + c + extra);

  if (op === 'login') {
    await requestLogin({ ...d, email: f.get('email'), ip });
    return htmlRes(codePage(String(f.get('email') || '').trim().toLowerCase(), f.get('next')));
  }
  if (op === 'code') {
    const r = await checkLogin({ ...d, email: f.get('email'), code: f.get('code6') });
    if (!r.ok) return htmlRes(codePage(String(f.get('email') || '').trim().toLowerCase(), f.get('next'), r.why || 'wrong'), 403);
    const next = normalize(f.get('next'));
    return redirect(next ? '/bon/' + next : '/bon/equipe', cookie(r.session, 400 * 86400));
  }
  if (op === 'logout') return redirect('/bon/equipe', cookie('', 0));

  if (!me) return htmlRes(loginPage(new URLSearchParams({ next: c })), 401);
  const by = me.name;
  if (op === 'use') {
    if (f.get('sure') !== '1') return htmlRes(confirmPage(await getVoucher(d.store, c), c, 'use', d.now));
    const r = await useVoucher({ ...d, code: c, by });
    return back(r.ok ? '?ok=use' : '');
  }
  if (op === 'activate') {
    const r = await activate({ ...d, code: c, from: f.get('from'), until: f.get('until'), by });
    return back(r.ok ? '?ok=activate' : r.why === 'date' ? '?bad=date' : '');
  }
  if (op === 'block') {
    if (f.get('sure') !== '1') return htmlRes(confirmPage(await getVoucher(d.store, c), c, 'block', d.now));
    const r = await block({ ...d, code: c, by, why: f.get('why') });
    return back(r.ok ? '?ok=block' : '');
  }
  if (!me.admin) return htmlRes(errorPage('Réservé à Ivana et Raoul.', 'fr'), 403);
  if (op === 'import') {
    const r = await importCodes({ ...d, codes: extractCodes(f.get('codes')), value: valueLabel(f.get('value')), kind: 'course', batch: f.get('batch') || '', by });
    return redirect(`/bon/equipe?added=${r.added.length}&skipped=${r.skipped.length}&bad=${r.bad.length}`);
  }
  if (op === 'generate') {
    const r = await generate({ ...d, n: f.get('n'), value: valueLabel(f.get('value')), kind: 'course', batch: f.get('batch') || '', by });
    return redirect(`/bon/equipe?added=${r.added.length}`);
  }
  return htmlRes(errorPage('Action inconnue.', 'fr'), 400);
}

async function api(request, d, q) {
  const op = q.get('op') || 'list';
  if (op === 'list') return jsonRes({ ok: true, vouchers: (await listVouchers(d.store)).map((v) => ({ ...v, state: state(v, d.now) })) });
  if (op === 'import' && request.method === 'POST') {
    const b = await request.json().catch(() => ({}));
    const r = await importCodes({ ...d, codes: b.codes || [], value: valueLabel(b.value), kind: b.kind || 'course', batch: b.batch || '', by: 'script' });
    for (const a of b.activate || []) {               // already paid ones: [{code, from, until}]
      r[a.code] = (await activate({ ...d, code: normalize(a.code), from: a.from, until: a.until, by: 'script' })).ok;
    }
    return jsonRes({ ok: true, ...r });
  }
  return jsonRes({ ok: false, error: 'unknown op' }, 400);
}

const valueLabel = (s) => String(s || '').trim().slice(0, 80) || '1 cours barista Hobby · 175 €';

function sameOrigin(request, url) {
  const o = request.headers.get('origin');
  if (!o) return true;
  // some browsers send "null" from our own pages; their Sec-Fetch-Site says where the click came from
  if (o === 'null') return request.headers.get('sec-fetch-site') === 'same-origin';                              // old browsers; the cookie is SameSite=Lax anyway
  let h; try { h = new URL(o).host; } catch { return false; }
  return [request.headers.get('x-forwarded-host'), request.headers.get('host'), url.host].filter(Boolean).includes(h);
}
// same-origin, not no-referrer: with no-referrer browsers send every form as origin "null" and sameOrigin() refuses it;
// same-origin still keeps the code in the address away from other sites
export const htmlRes = (body, status = 200, extra = {}) =>
  new Response(body, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', 'Referrer-Policy': 'same-origin', ...extra } });
const jsonRes = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
function redirect(to, setCookie) {
  const h = { Location: to, 'Cache-Control': 'no-store' };
  if (setCookie) h['Set-Cookie'] = setCookie;
  return new Response(null, { status: 303, headers: h });
}

// ---------- pages ----------
export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
const nb = (s) => String(s).replace(/ ([?:!;»])/g, ' $1');

const CSS = `*{box-sizing:border-box}body{margin:0;background:#fff;color:#000;font:17px/1.45 "Helvetica Neue",Helvetica,Arial,sans-serif}
main{max-width:480px;margin:0 auto;padding:20px 18px 44px}
.top{display:flex;align-items:center;justify-content:space-between;border-bottom:1.5px solid #000;padding:0 0 12px;margin:0 0 20px}
.top img{width:132px;height:auto;display:block}.top span{font-size:12px;letter-spacing:.12em;text-transform:uppercase}
.big{border:2.5px solid #000;border-radius:18px;padding:20px 14px 18px;text-align:center;margin:0 0 18px}
.big i{display:block;font-style:normal;font-size:56px;line-height:1;font-weight:700}.big b{display:block;font-size:24px;line-height:1.15;margin-top:8px}
.ok{background:#7eb24f}.no{background:#ef3936;color:#fff}.wait{background:#e8ff3a}.done{background:#000;color:#fff}.old{background:#dcdad5}
.code{font:600 26px/1 "Avenir Next",Futura,"Helvetica Neue",sans-serif;letter-spacing:.06em;margin:4px 0 12px}.strike{text-decoration:line-through;text-decoration-color:#ef3936;text-decoration-thickness:3px}
p{margin:6px 0}.soft{color:#444;font-size:15px;margin-top:16px}.small{font-size:14px;color:#777;margin-top:28px}
.row{display:flex;gap:10px;justify-content:space-between;border-top:1px solid #dcdad5;padding:8px 0;font-size:16px}.row span:first-child{color:#666}
button,.btn{display:block;width:100%;margin:18px 0 0;border:2px solid #000;border-radius:999px;background:#000;color:#fff;font:700 19px/1 "Helvetica Neue",Helvetica,Arial,sans-serif;padding:18px;text-align:center;text-decoration:none;cursor:pointer}
button.light,.btn.light{background:#fff;color:#000}button.red{background:#ef3936;border-color:#ef3936}
input,textarea,select{width:100%;font:inherit;border:2px solid #000;border-radius:12px;padding:12px;margin:6px 0 0;background:#fff}
input.code6{font:600 30px/1 "Avenir Next",Futura,sans-serif;letter-spacing:.3em;text-align:center}
label{display:block;margin:14px 0 0;font-size:15px;color:#444}
.hint{background:#e8ff3a;border:2px solid #000;border-radius:12px;padding:10px 12px;font-size:15px;margin:14px 0 0}
.flash{border:2px solid #000;border-radius:12px;padding:10px 12px;margin:0 0 16px;font-size:15px;background:#f3f3f1}
table{width:100%;border-collapse:collapse;font-size:14px;margin-top:8px}td,th{text-align:left;padding:7px 4px;border-top:1px solid #dcdad5;vertical-align:top}
th{font-size:12px;letter-spacing:.06em;text-transform:uppercase;color:#666}td a{color:#000;font-weight:600;white-space:nowrap}
.chip{display:inline-block;padding:2px 9px;border-radius:999px;border:1.5px solid #000;font-size:12px;white-space:nowrap;font-weight:600}
.chip.valid{background:#7eb24f}.chip.used{background:#000;color:#fff}.chip.blocked{background:#ef3936;color:#fff;border-color:#ef3936}.chip.expired{background:#dcdad5}
.item{display:block;border-top:1px solid #dcdad5;padding:10px 2px;color:#000;text-decoration:none}.item:last-child{border-bottom:1px solid #dcdad5}
.l1{display:flex;justify-content:space-between;align-items:center;gap:8px}.l1 b{font:600 17px/1.2 "Avenir Next",Futura,"Helvetica Neue",sans-serif;letter-spacing:.04em}
.l2{display:block;font-size:14px;color:#555;margin-top:3px}.log{list-style:none;padding:0;margin:6px 0 0;font-size:14px;color:#444}.log li{border-top:1px solid #dcdad5;padding:7px 0}
.stats{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin:6px 0 18px}.stats div{border:2px solid #000;border-radius:12px;padding:8px;text-align:center;font-size:12px}.stats b{display:block;font-size:24px}
h2{font-size:15px;letter-spacing:.06em;text-transform:uppercase;margin:28px 0 6px}details{margin-top:10px}summary{cursor:pointer;font-weight:600}`;

export function shell(title, body, head = 'vérifier un bon', lang = 'fr') {
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>${esc(title)} · Cereal Lovers</title>
<link rel="icon" href="/img/favicon.svg"><style>${CSS}</style></head>
<body><main><div class="top"><a href="https://www.cereallovers.lu/"><img src="/el/logo.svg" alt="Cereal Lovers"></a><span>${esc(head)}</span></div>${lang === 'fr' ? nb(body) : body}</main></body></html>`;
}
// what a client sees (the voucher check and the booking pages) is in English
export const guestShell = (title, body, head = 'check a voucher') => shell(title, body, head, 'en');
export const big = (cls, icon, text) => `<div class="big ${cls}"><i>${icon}</i><b>${esc(text)}</b></div>`;
export const row = (k, v) => `<div class="row"><span>${esc(k)}</span><span>${esc(v)}</span></div>`;
// Where the Hobby course is: our atelier in Beggen, not the café (Ivana, 17 Dec 2026: "quite large" on the booking page).
export const ATELIER = { name: 'Our atelier in Beggen', street: '1–5 rue de Neuerburg', city: 'L-2215 Luxembourg',
  map: 'https://www.google.com/maps/search/?api=1&amp;query=1-5%20rue%20de%20Neuerburg%2C%20L-2215%20Luxembourg' };
export const atelierBox = () => `<div class="atelier" style="border:3px solid #000;border-radius:16px;padding:16px 18px;margin:18px 0;background:#fff">
<div style="font-size:13px;letter-spacing:.08em;text-transform:uppercase">The course takes place here</div>
<div style="font-size:26px;font-weight:700;line-height:1.15;margin:8px 0 4px">${ATELIER.name}</div>
<div style="font-size:21px;line-height:1.3">${ATELIER.street}<br>${ATELIER.city}</div>
<div style="font-size:15px;line-height:1.4;margin-top:10px"><b>Not at the café</b> on Place du Théâtre.<br><a href="${ATELIER.map}">Open the map</a></div></div>`;
// the way in for the team, in French like the rest of the team's side (Ivana, 22 Dec 2026: "The Espace team needs to stay French")
const teamLink = (c) => `<p class="small"><a lang="fr" href="/bon/equipe${c ? '?next=' + esc(c) : ''}">Espace équipe</a></p>`;
const STATE_FR = { unsold: 'pas encore vendu', valid: 'valable', used: 'utilisé', blocked: 'bloqué', expired: 'expiré' };

export function publicVoucherPage(v, c, now) {
  const st = state(v, now);
  let body;
  if (st === 'valid') body = `${big('ok', '✓', 'This voucher is valid.')}<div class="code">${esc(c)}</div>
${row('Good for', valueEn(v.value))}${row('Valid until', dayEn(v.validUntil))}${v.bookedFor ? row('Booked for', saturdayEn(v.bookedFor)) : ''}
${v.bookedFor ? '<p class="soft">Your Saturday is booked. Bring this voucher on the day: we scan it at the course, and then it’s used.</p>'
    : v.kind === 'amount' ? '<p class="soft">Use it at the counter, 11C Place du Théâtre. Keep it to yourself, like cash.</p>'
    : `<a class="btn" href="/reserver?code=${esc(c)}">Book my Saturday</a><p class="soft">Pick your Saturday online with this voucher. We scan it on the day, and then it’s used. Keep it to yourself, like cash.</p>`}${v.kind === 'amount' ? '' : atelierBox()}`;
  else if (st === 'used') body = `${big('no', '✕', 'This voucher has already been used.')}<div class="code strike">${esc(c)}</div>${row('Used on', dayEn(v.usedAt))}
<p class="soft">It can’t be used again. Any questions? Ask us at the counter, 11C Place du Théâtre.</p>`;
  else if (st === 'blocked') body = `${big('no', '✕', 'This voucher has been blocked.')}<div class="code strike">${esc(c)}</div>
<p class="soft">It can’t be used any more. If it’s yours, ask us at the counter, 11C Place du Théâtre.</p>`;
  else if (st === 'expired') body = `${big('old', '!', 'This voucher has expired.')}<div class="code">${esc(c)}</div>${row('Valid until', dayEn(v.validUntil))}
<p class="soft">Come and talk to us at the counter, 11C Place du Théâtre.</p>`;
  else return unknownPage(c, null);
  return guestShell('Voucher ' + c, body + teamLink(c));
}

export function unknownPage(c, me) {
  const code = `<div class="code">${esc(normalize(c) || String(c).slice(0, 20))}</div>`;
  if (me) return shell('Code inconnu', `${big('no', '?', 'Code inconnu.')}${code}
<p class="soft">Ce code n’est pas dans notre liste : ce n’est pas un vrai bon (ou une faute de frappe).</p>
<a class="btn light" href="/bon/equipe">Retour à la liste</a>`);
  return guestShell('Unknown code', `${big('no', '?', 'Unknown code.')}${code}
<p class="soft">${NOT_FOUND} Or ask us at the counter, 11C Place du Théâtre.</p>
${teamLink(c)}`);
}

export function teamVoucherPage(v, c, me, now, q = new URLSearchParams()) {
  if (!v) return unknownPage(c, me);
  const st = state(v, now);
  const ok = q.get('ok'), bad = q.get('bad');
  const head = `vérifier · ${me.name}`;
  const rows = row('Ce qu’il offre', v.value) + (v.from ? row('Offert par', v.from) : '') +
    (v.soldAt ? row('Payé le', jour(v.soldAt)) : '') + (v.validUntil ? row('Valable jusqu’au', jour(v.validUntil)) : '') + bookedRow(v);
  const form = (op, label, cls = '', inner = '') => `<form method="post" action="/bon/${esc(c)}"><input type="hidden" name="op" value="${op}"><input type="hidden" name="code" value="${esc(c)}">${inner}<button class="${cls}">${esc(label)}</button></form>`;
  const blockLink = `<details><summary>Perdu, volé, ou une erreur ?</summary>${form('block', 'Bloquer ce bon', 'light')}</details>`;
  let body;
  if (st === 'used' && ok === 'use' && v.usedBy === me.name && now - Number(v.usedAt) < 10 * MIN) body = `${big('done', '✓', 'C’est fait.')}<div class="code strike">${esc(c)}</div><p>Bon utilisé à ${esc(heure(v.usedAt))} par ${esc(v.usedBy)}. Bon cours !</p>${rows}`;
  else if (st === 'valid') body = `${big('ok', '✓', 'VALABLE')}<div class="code">${esc(c)}</div>${ok === 'activate' ? '<div class="flash">Activé. Le client peut recevoir son bon.</div>' : ''}${rows}
<div class="hint">Avant d’utiliser : demande qui l’a offert, et compare avec « Offert par ».</div>
${form('use', 'Utiliser ce bon')}${blockLink}`;
  else if (st === 'expired') body = `${big('old', '!', 'EXPIRÉ')}<div class="code">${esc(c)}</div>${rows}${form('use', 'Utiliser quand même', 'light')}${blockLink}`;
  else if (st === 'used') body = `${big('no', '✕', 'DÉJÀ UTILISÉ')}<div class="code strike">${esc(c)}</div>${row('Utilisé le', quand(v.usedAt))}${row('Par', v.usedBy)}${rows}
<p class="soft">Ce bon ne peut plus servir. Une copie ou une capture d’écran affiche la même chose.</p>`;
  else if (st === 'blocked') body = `${big('no', '✕', 'BLOQUÉ')}<div class="code strike">${esc(c)}</div>${row('Bloqué le', quand(v.blockedAt))}${row('Par', v.blockedBy)}${v.blockedWhy ? row('Pourquoi', v.blockedWhy) : ''}${rows}`;
  else body = `${big('wait', '…', 'PAS ENCORE ACTIVÉ')}<div class="code">${esc(c)}</div>${row('Ce qu’il offre', v.value)}
<p class="soft">Ce code n’est pas encore vendu. Quand le paiement est arrivé, active-le : il devient valable.</p>${bad === 'date' ? '<div class="flash">Cette date est déjà passée.</div>' : ''}
${form('activate', 'Paiement reçu : activer', '', `<label>Offert par (nom de la personne qui a payé)<input name="from" required maxlength="80" placeholder="ex. Georgiana Buturoiu"></label>
<label>Valable jusqu’au (comme sur le bon)<input type="date" name="until" value="${validTo(now)}"></label>`)}${blockLink}`;
  return shell('Bon ' + c, body + `<a class="btn light" href="/bon/equipe">Tous les bons</a>`, head);
}

export function confirmPage(v, c, op, now) {
  if (!v) return unknownPage(c, true);
  const use = op === 'use';
  return shell('Sûr ?', `${big(use ? 'ok' : 'no', '?', use ? 'Utiliser ce bon ?' : 'Bloquer ce bon ?')}<div class="code">${esc(c)}</div>
${row('Ce qu’il offre', v.value)}${v.from ? row('Offert par', v.from) : ''}
<p class="soft">${use ? 'Après ça, il ne pourra plus jamais servir. Fais-le quand la personne est là.' : 'Après ça, il ne pourra plus servir. Le client recevra un nouveau code.'}</p>
<form method="post" action="/bon/${esc(c)}"><input type="hidden" name="op" value="${op}"><input type="hidden" name="code" value="${esc(c)}"><input type="hidden" name="sure" value="1">
${use ? '' : '<label>Pourquoi (un mot)<input name="why" maxlength="200" placeholder="ex. code perdu, nouveau code envoyé"></label>'}
<button class="${use ? '' : 'red'}">${use ? 'Oui, utiliser maintenant' : 'Oui, bloquer'}</button></form>
<a class="btn light" href="/bon/${esc(c)}">Non, retour</a>`, 'confirmer');
}

// lang 'fr' for the messages only the team can get
export function errorPage(msg, lang = 'en') {
  const [title, link] = lang === 'fr' ? ['Oups', 'Vérifier un bon'] : ['Oops', 'Check a voucher'];
  return shell(title, `<h1 style="font-size:26px;margin:0 0 6px">${title}.</h1><p>${esc(msg)}</p><p class="small"><a href="/bon">${link}</a></p>`, link.toLowerCase(), lang);
}

// when something breaks: French on a team phone or on the way into the team space, English for a visitor
export function hiccup(request) {
  const team = new URL(request.url).searchParams.get('page') === 'equipe' || (request.headers.get('cookie') || '').includes(COOKIE + '=');
  return team ? errorPage('Petit souci technique. Réessaie dans un instant.', 'fr') : errorPage('Small technical hiccup. Try again in a moment.');
}

export function homePage(bad) {
  return guestShell('Check a voucher', `<h1 style="font-size:26px;margin:0 0 6px">Check a gift voucher</h1>
<p class="soft" style="margin-top:0">Type the code printed on the voucher (CL-XXXX-XXXX), or scan its QR code.</p>
${bad ? `<div class="flash">${BAD_SHAPE}</div>` : ''}
<form method="get" action="/bon"><input name="code" placeholder="CL-XXXX-XXXX" autocapitalize="characters" autocomplete="off" required><button>Check</button></form>
${teamLink()}`);
}

export function loginPage(q = new URLSearchParams()) {
  const next = normalize(q.get('next'));
  return shell('Équipe', `<h1 style="font-size:26px;margin:0 0 6px">Connexion équipe</h1>
<p class="soft" style="margin-top:0">Une seule fois par téléphone. Ensuite, scanner un bon suffit.</p>
<form method="post" action="/bon/equipe"><input type="hidden" name="op" value="login"><input type="hidden" name="next" value="${esc(next)}">
<label>Ton e-mail Cereal Lovers<input type="email" name="email" required autocomplete="email" placeholder="prenom.nom@cereallovers.lu"></label>
<button>Recevoir mon code</button></form>
<p class="small">Fais-le dans le navigateur qui s’ouvre quand tu scannes un QR code (Safari sur iPhone, Chrome sur Android).</p>`, 'équipe');
}

export function codePage(email, next, why = '') {
  const msg = { wrong: 'Ce n’est pas le bon code. Réessaie.', expired: 'Ce code a expiré. Demandes-en un nouveau.', tries: 'Trop d’essais. Demande un nouveau code.' }[why] || '';
  return shell('Ton code', `<h1 style="font-size:26px;margin:0 0 6px">Regarde tes e-mails</h1>
<p class="soft" style="margin-top:0">Si <b>${esc(email)}</b> fait partie de l’équipe, un code à 6 chiffres vient de partir (valable 15 minutes).</p>
${msg ? `<div class="flash">${esc(msg)}</div>` : ''}
<form method="post" action="/bon/equipe"><input type="hidden" name="op" value="code"><input type="hidden" name="email" value="${esc(email)}"><input type="hidden" name="next" value="${esc(normalize(next))}">
<label>Le code reçu<input class="code6" name="code6" inputmode="numeric" pattern="[0-9 ]*" maxlength="7" required autocomplete="one-time-code"></label>
<button>Me connecter sur ce téléphone</button></form>
<a class="btn light" href="/bon/equipe">Recommencer</a>`, 'équipe');
}

export async function teamPage(me, d, q) {
  const all = await listVouchers(d.store);
  const by = (s) => all.filter((v) => state(v, d.now) === s).length;
  const added = q.get('added'), skipped = q.get('skipped'), badN = q.get('bad');
  const flash = added !== null ? `<div class="flash">${esc(added)} code(s) ajouté(s)${Number(skipped) ? `, ${esc(skipped)} déjà là` : ''}${Number(badN) ? `, ${esc(badN)} pas au bon format` : ''}.</div>`
    : q.get('bad') === '1' ? '<div class="flash">Ce code n’a pas la bonne forme. Il ressemble à CL-7K3M-Q9TX.</div>' : '';
  const rows = all.slice().reverse().map((v) => {
    const st = state(v, d.now);
    const when = st === 'used' ? 'utilisé le ' + court(v.usedAt) + (v.usedBy ? ' par ' + v.usedBy : '') : st === 'blocked' ? 'bloqué le ' + court(v.blockedAt)
      : st === 'valid' || st === 'expired' ? 'jusqu’au ' + court(v.validUntil) : v.batch || '';
    const line2 = [v.from, when].filter(Boolean).join(' · ');
    return `<a class="item" href="/bon/${esc(v.code)}"><span class="l1"><b>${esc(v.code)}</b><span class="chip ${st}">${esc(STATE_FR[st])}</span></span>${line2 ? `<span class="l2">${esc(line2)}</span>` : ''}</a>`;
  }).join('');
  const logs = (await d.store.lrange('vlog', 15)).map((s) => { try { return JSON.parse(s); } catch { return null; } }).filter(Boolean)
    .map((l) => `<li>${esc(court(l.at) + ' ' + heure(l.at))} · ${esc(l.who || 'script')} · ${esc({ use: 'utilisé', activate: 'activé', block: 'bloqué', import: 'ajouté', book: 'réservé' }[l.op] || l.op)} ${esc(l.code || l.extra)}</li>`).join('');
  const admin = me.admin ? `<h2>Ajouter des codes</h2>
<details><summary>Créer de nouveaux codes</summary><form method="post" action="/bon/equipe"><input type="hidden" name="op" value="generate">
<label>Combien<input type="number" name="n" min="1" max="50" value="10"></label><label>Ce qu’ils offrent<input name="value" value="1 cours barista Hobby · 175 €"></label>
<label>Nom du lot (pour s’y retrouver)<input name="batch" placeholder="ex. lot 2, Saint-Valentin"></label><button>Créer</button></form></details>
<details><summary>Importer une liste de codes</summary><form method="post" action="/bon/equipe"><input type="hidden" name="op" value="import">
<label>Un code par ligne<textarea name="codes" rows="6" placeholder="CL-XXXX-XXXX"></textarea></label><label>Ce qu’ils offrent<input name="value" value="1 cours barista Hobby · 175 €"></label>
<label>Nom du lot<input name="batch" placeholder="ex. lot 1, Noël 2026"></label><button>Importer</button></form></details>` : '';
  return shell('Les bons', `${flash}<h1 style="font-size:26px;margin:0 0 4px">Bonjour ${esc(me.name)}</h1>
<p class="soft" style="margin-top:0">Scanne le QR d’un bon avec l’appareil photo, ou tape son code.</p>
<form method="get" action="/bon/equipe"><input name="code" placeholder="CL-XXXX-XXXX" autocapitalize="characters" autocomplete="off" required><button>Vérifier</button></form>
<h2>Les bons</h2><div class="stats"><div><b>${by('valid')}</b>valables</div><div><b>${by('used')}</b>utilisés</div><div><b>${by('unsold')}</b>pas vendus</div><div><b>${by('blocked') + by('expired')}</b>bloqués / expirés</div></div>
${all.length ? `<div class="list">${rows}</div>` : '<p class="soft">Aucun bon pour l’instant.</p>'}
${await teamSaturdays(d)}
${logs ? `<h2>Dernières actions</h2><ul class="log">${logs}</ul>` : ''}
${admin}
<form method="post" action="/bon/equipe"><input type="hidden" name="op" value="logout"><button class="light">Me déconnecter de ce téléphone</button></form>`, 'équipe · ' + me.name);
}

// ---------- the login email ----------
export function loginEmail(name, code, link = '') {
  const spaced = code.slice(0, 3) + ' ' + code.slice(3);
  const subject = `Ton code : ${spaced}`;
  const html = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;background:#fff"><div style="max-width:480px;margin:0 auto;padding:22px 18px;font:16px/1.5 Helvetica,Arial,sans-serif;color:#000">
<p style="margin:0 0 10px;font-size:18px">Salut ${esc(name)},</p>
<p style="margin:0">Voici ton code pour vérifier les bons cadeaux sur ce téléphone :</p>
<p style="margin:18px 0;font:700 34px/1 Helvetica,Arial,sans-serif;letter-spacing:.12em">${esc(spaced)}</p>
<p style="margin:0">Tape-le sur la page qui te l’a demandé. Il est valable 15 minutes.</p>
${link ? `<p style="margin:14px 0 0">Page fermée entre-temps ? <a href="${esc(link)}" style="color:#000;font-weight:700">Ouvre-la ici</a>, puis tape le code.</p>` : ''}
<p style="margin:26px 0 0;padding-top:12px;border-top:1px solid #eee;font-size:13px;color:#888">Tu n’as rien demandé ? Ignore cet e-mail, personne ne peut se connecter sans ce code.</p>
</div></body></html>`;
  const text = `Salut ${name},\n\nVoici ton code pour vérifier les bons cadeaux sur ce téléphone :\n\n${spaced}\n\nTape-le sur la page qui te l'a demandé. Il est valable 15 minutes.${link ? '\nPage fermée entre-temps ? ' + link : ''}\n\nTu n'as rien demandé ? Ignore cet e-mail.`;
  return { subject, html, text };
}

export const STATES = STATE_FR;
