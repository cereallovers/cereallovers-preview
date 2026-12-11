// The follow-up engine: save a request, tell Laura, thank the customer, remind Laura, close it,
// and send hello@ one summary every Monday (plus a copy of the last reminder if a request is stuck).
// Everything here takes its tools (store, send, clock, settings) as arguments, so it runs
// the same on Vercel and in the local tests (tools/leads/test.mjs).
import crypto from 'node:crypto';
import { newLeadEmail, reminderEmail, reportEmail, thankYouEmail, digestEmail, OUTCOMES } from './templates.js';
import { heureCalme, lundiMatin } from './fr.js';

const MIN = 60000;
const KEEP_DAYS = 365;                       // the privacy note promises 12 months

export function settings(env = process.env) {
  const prod = env.VERCEL_ENV === 'production';
  // real addresses only in production; a preview must name its own test addresses, or it sends nothing
  const pick = (name, real) => env[name] || (prod ? real : '');
  return {
    live: prod,
    to: pick('LEAD_TO', 'laura.lefevre@cereallovers.lu'),
    cc: pick('LEAD_CC', 'hello@cereallovers.lu'),
    report: pick('REPORT_TO', 'hello@cereallovers.lu'),
    r1: Number(env.REMIND1_MIN || 24 * 60) * MIN,
    r2: Number(env.REMIND2_MIN || 72 * 60) * MIN,
    quiet: env.QUIET_HOURS ?? '21-8',
    secret: env.LEAD_SECRET || '',
    base: env.PUBLIC_BASE_URL || '',
    bypass: env.VERCEL_ENV === 'preview' ? (env.VERCEL_AUTOMATION_BYPASS_SECRET || '') : '',
    fromCustomer: env.MAIL_FROM_CUSTOMER || 'Cereal Lovers <demandes@cereallovers.lu>',
    thanks: env.THANK_CUSTOMER !== 'off',
  };
}

// ---------- the signed link behind "J'ai répondu" ----------
export function sign(id, secret) {
  if (!secret) throw new Error('LEAD_SECRET missing');
  return crypto.createHmac('sha256', secret).update('lead:' + id).digest('base64url').slice(0, 22);
}
export function verify(id, t, secret) {
  if (!id || !t || !secret) return false;
  const a = Buffer.from(sign(id, secret)), b = Buffer.from(String(t));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
export function closeLink(lead, cfg) {
  const base = (cfg.base || lead.base || '').replace(/\/$/, '');
  let u = base + '/repondu?i=' + encodeURIComponent(lead.id) + '&t=' + sign(lead.id, cfg.secret);
  // previews sit behind the Vercel login; the test links carry the bypass so they open on a phone
  if (cfg.bypass) u += '&x-vercel-protection-bypass=' + cfg.bypass + '&x-vercel-set-bypass-cookie=true';
  return u;
}

// ---------- 1. a new request from the form ----------
const clip = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function clean(body) {
  return {
    name: clip(body.name, 100),
    email: clip(body.email, 200).toLowerCase(),
    about: clip(body.about, 300),
    session: clip(body.session, 60),
    ps: clip(body.ps, 1500),
    page: clip(body.page, 40),
    lang: clip(body.lang, 5),
  };
}

export async function createLead({ store, send, now, cfg, body, base, ip }) {
  if (body.company) return { ok: true, spam: true };          // the honeypot: look happy, keep nothing
  const f = clean(body);
  if (!EMAIL.test(f.email)) return { ok: false, status: 400, error: 'email' };
  if (ip && (await store.incrWindow('rate:' + ip, 3600)) > 8) return { ok: false, status: 429, error: 'slow down' };

  const id = crypto.randomBytes(9).toString('base64url');
  const lead = { id, created: now, status: 'open', ...f, base: base || '' };
  await store.hset('lead:' + id, lead);
  await store.expire('lead:' + id, KEEP_DAYS * 86400);
  await store.zadd('open', now, id);
  await store.zadd('all', now, id);
  // saved: from here on the request cannot be lost. Telling Laura is next; if that fails, the sweep retries it.
  const told = await tellLaura({ store, send, cfg, lead }).catch((e) => ({ error: e.message }));
  const thanked = await thankCustomer({ store, send, cfg, lead }).catch((e) => ({ error: e.message }));
  return { ok: true, id, told, thanked };
}

// The customer hears back at once. Replies go to Laura. Outside production only the test addresses get it.
async function thankCustomer({ store, send, cfg, lead }) {
  if (!cfg.thanks || !cfg.to) return { skipped: 'off' };
  const testers = [cfg.to, cfg.cc, cfg.report].join(',').toLowerCase().split(',').map((x) => x.trim()).filter(Boolean);
  if (!cfg.live && !testers.includes(String(lead.email).toLowerCase())) return { skipped: 'not a test address' };
  if (!(await store.hsetnx('lead:' + lead.id, 'ack', Date.now()))) return { skipped: 'already' };
  try {
    const m = thankYouEmail(lead);
    await send({ from: cfg.fromCustomer, to: lead.email, replyTo: cfg.to, ...m, idempotencyKey: 'ack-' + lead.id });
    return { sent: true };
  } catch (e) {
    await store.hdel('lead:' + lead.id, 'ack');
    throw e;
  }
}

async function tellLaura({ store, send, cfg, lead }) {
  if (!cfg.to) return { skipped: 'no recipient' };
  if (!(await store.hsetnx('lead:' + lead.id, 'n0', Date.now()))) return { skipped: 'already' };
  try {
    const m = newLeadEmail(lead, closeLink(lead, cfg));
    await send({ to: cfg.to, replyTo: lead.email, ...m, idempotencyKey: 'n0-' + lead.id });
    return { sent: true };
  } catch (e) {
    await store.hdel('lead:' + lead.id, 'n0');
    throw e;
  }
}

// ---------- 2. the sweep: runs every 15 minutes, sends whatever is due ----------
export async function sweep({ store, send, now, cfg }) {
  const done = [];
  const quiet = heureCalme(now, cfg.quiet);
  for (const id of await store.zrange('open')) {
    const lead = await store.hgetall('lead:' + id);
    if (!lead.id || lead.status !== 'open') { await store.zrem('open', id); continue; }
    const age = now - Number(lead.created);
    if (age > 30 * 86400000) { await store.zrem('open', id); continue; }   // stays in the history, stops being checked

    if (!lead.n0 && age > 2 * MIN) {
      const r = await tellLaura({ store, send, cfg, lead }).catch((e) => ({ error: e.message }));
      done.push({ id, step: 'new', ...r });
    }
    if (!lead.ack && age > 2 * MIN && age < 6 * 60 * MIN) {
      const r = await thankCustomer({ store, send, cfg, lead }).catch((e) => ({ error: e.message }));
      if (r.sent || r.error) done.push({ id, step: 'thanks', ...r });
    }
    if (quiet || !cfg.to) continue;
    let n = 0;
    if (age >= cfg.r2 && !lead.r2) n = 2;
    else if (age >= cfg.r1 && !lead.r1) n = 1;
    if (!n) continue;
    if (!(await store.hsetnx('lead:' + id, 'r' + n, now))) continue;       // someone else got there first
    if (n === 2 && !lead.r1) await store.hset('lead:' + id, { r1: 'skipped' });
    try {
      const m = reminderEmail(lead, closeLink(lead, cfg), n, now);
      await send({ to: cfg.to, cc: n === 2 ? cfg.cc : undefined, replyTo: lead.email, ...m, idempotencyKey: 'r' + n + '-' + id });
      done.push({ id, step: 'reminder ' + n });
    } catch (e) {
      await store.hdel('lead:' + id, 'r' + n);
      done.push({ id, step: 'reminder ' + n, error: e.message });
    }
  }
  // reports that could not be sent at closing time
  for (const id of await store.zrange('unreported')) {
    const lead = await store.hgetall('lead:' + id);
    const r = lead.id ? await report({ store, send, cfg, lead, now }).catch((e) => ({ error: e.message })) : { gone: true };
    if (!r.error) await store.zrem('unreported', id);
    done.push({ id, step: 'report', ...r });
  }
  // Monday from 08:00 in Luxembourg: the weekly summary for hello@, once
  const monday = lundiMatin(now);
  if (monday && cfg.report && (await store.hsetnx('digests', monday, now))) {
    try { await weeklyDigest({ store, send, cfg, now }); done.push({ step: 'digest', week: monday }); }
    catch (e) { await store.hdel('digests', monday); done.push({ step: 'digest', error: e.message }); }
  }
  return done;
}

// ---------- 4. the weekly summary for hello@ ----------
export async function weeklyDigest({ store, send, cfg, now }) {
  if (!cfg.report) return { skipped: 'no recipient' };
  const since = now - 7 * 86400000;
  const load = async (ids) => (await Promise.all(ids.map((id) => store.hgetall('lead:' + id)))).filter((l) => l.id);
  const fresh = await load(await store.zrangebyscore('all', since, now));
  const closed = (await load(await store.zrangebyscore('closed', since, now))).filter((l) => l.status === 'closed');
  const open = (await load(await store.zrange('open'))).filter((l) => l.status === 'open');
  const m = digestEmail({ now, since, fresh, closed, open });
  await send({ to: cfg.report, ...m });
  return { sent: true, fresh: fresh.length, closed: closed.length, open: open.length };
}

// ---------- 3. Laura closes it ----------
export async function closeLead({ store, send, now, cfg, id, outcome, note }) {
  const lead = await store.hgetall('lead:' + id);
  if (!lead.id) return { ok: false, error: 'gone' };
  if (lead.status !== 'open') return { ok: true, already: true, lead };
  const o = OUTCOMES[outcome] ? outcome : 'repondu';
  const upd = { status: 'closed', closedAt: now, outcome: o, note: clip(note, 600) };
  await store.hset('lead:' + id, upd);
  await store.zrem('open', id);
  await store.zadd('closed', now, id);
  Object.assign(lead, upd);
  // hello@ hears at once only about a request it was alerted about (72 h); the rest is in the Monday summary
  if (!lead.r2 || lead.r2 === 'skipped') return { ok: true, lead, report: { skipped: 'in the Monday summary' } };
  const r = await report({ store, send, cfg, lead, now }).catch((e) => ({ error: e.message }));
  if (r.error) await store.zadd('unreported', now, id);
  return { ok: true, lead, report: r };
}

async function report({ store, send, cfg, lead, now }) {
  if (!cfg.report) return { skipped: 'no recipient' };
  if (!(await store.hsetnx('lead:' + lead.id, 'reported', now))) return { skipped: 'already' };
  try {
    const m = reportEmail(lead, Number(lead.closedAt) || now);
    await send({ to: cfg.report, replyTo: cfg.to, ...m, idempotencyKey: 'rep-' + lead.id });
    return { sent: true };
  } catch (e) {
    await store.hdel('lead:' + lead.id, 'reported');
    throw e;
  }
}
