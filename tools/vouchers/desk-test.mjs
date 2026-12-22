// Local test of the team desk (/equipe): who is on the team, logging in by first name,
// the voucher generator, bookings and the 2027 calendar. Storage in memory, mail captured, fake clock.
// Run: node tools/vouchers/desk-test.mjs
import assert from 'node:assert/strict';
import { memoryStore } from '../../cereallovers-preview/api/_lib/store.js';
import * as V from '../../cereallovers-preview/api/_lib/vouchers.js';
import * as T from '../../cereallovers-preview/api/_lib/team.js';
import * as D from '../../cereallovers-preview/api/_lib/desk.js';
import * as R from '../../cereallovers-preview/api/_lib/deskroutes.js';
import * as P from '../../cereallovers-preview/api/_lib/deskpages.js';
import { readFileSync } from 'node:fs';

const T0 = Date.parse('2026-12-12T10:00:00Z');
let passed = 0, failed = 0;
const ok = async (name, fn) => {
  try { await fn(); passed++; console.log('  ✓', name); }
  catch (e) { failed++; console.log('  ✗', name, '\n      ' + String(e.message).split('\n').filter(Boolean).slice(0, 3).join(' | ')); }
};
const flat = (s) => String(s).replace(/ /g, ' ');

export function rig(env = {}) {
  const store = memoryStore(), sent = [];
  const cfg = V.settings({ VERCEL_ENV: 'production', LEAD_SECRET: 'test-secret', CRON_SECRET: 'cron-test',
    VOUCHER_TEAM: 'ivana.thill@cereallovers.lu,laura.lefevre@cereallovers.lu,jordan.pompey@cereallovers.lu,hello@cereallovers.lu', ...env });
  const d = { store, send: async (m) => { sent.push(m); return { id: 'x' }; }, cfg, now: T0 };
  return { store, sent, cfg, d };
}

console.log('team desk: the team');

await ok('names: first name found whatever the case, spaces or accents; a one-letter slip too, if only one person fits', async () => {
  const t = rig();
  const list = await T.roster(t.store, t.cfg);
  for (const typed of ['laura', ' LAURA ', 'Laurà', 'Laura Lefevre']) assert.equal(T.findByName(list, typed)?.email, 'laura.lefevre@cereallovers.lu', typed);
  for (const typed of ['bob', '', 'l', 'lorra', 'x@gmail.com']) assert.equal(T.findByName(list, typed), null, typed);
  for (const typed of ['lauraa', 'Lara', 'Raul', 'Joradn ', 'hello@cereallovers.lu', ' Laura.Lefevre@CerealLovers.lu ']) assert.ok(T.findByName(list, typed), typed);
  assert.equal(T.findByName(list, 'Raul').name, 'Raoul');
  assert.equal(T.findByName(list, 'hello@cereallovers.lu').name, 'Raoul');
  assert.equal(T.findByName(list, 'hello')?.email, 'hello@cereallovers.lu');
});

await ok('names (Ivana, 16 Dec): Josy is found as Josy or as Jocelyne, the first name in her address', async () => {
  const t = rig({ VERCEL_ENV: 'preview', VOUCHER_TEAM: '' });
  const list = await T.roster(t.store, t.cfg);
  const josy = list.find((m) => m.email === 'jocelyne.rasoanjanahary@cereallovers.lu');
  assert.equal(josy?.name, 'Josy');
  assert.equal(josy.admin, true);
  for (const typed of ['Josy', 'jocelyne', 'Jocelyne Rasoanjanahary', ' JOCELYNE ']) assert.equal(T.findByName(list, typed)?.email, 'jocelyne.rasoanjanahary@cereallovers.lu', typed);
  assert.equal(T.findByName(list, 'Jocelyn')?.name, 'Josy');               // one letter off her address
  assert.equal(T.findByName(list, 'jocelyne.rasoanjanahary@cereallovers.lu')?.name, 'Josy');
  assert.equal(T.findByName(list, 'hello')?.email, 'hello@cereallovers.lu');
  assert.equal(T.findByName(list, 'ivana')?.email, 'ivana.thill@cereallovers.lu');
  assert.equal(list.some((m) => m.email === 'josy@cereallovers.lu'), false);
});

await ok('codes (Ivana, 16 Dec): asked again because the mail was slow, the first code still works', async () => {
  const t = rig();
  const a = await T.requestLoginByName({ ...t.d, name: 'Jordan' });
  const b = await T.requestLoginByName({ ...t.d, name: 'Jordan' });
  const c = await T.requestLoginByName({ ...t.d, name: 'Jordan' });
  assert.equal(new Set([a.code, b.code, c.code]).size, 3, 'three different codes');
  const email = 'jordan.pompey@cereallovers.lu';
  assert.equal((await V.checkLogin({ ...t.d, email, code: a.code })).ok, true, 'the first of three still lets him in');
  assert.equal((await V.checkLogin({ ...t.d, email, code: c.code })).ok, false, 'once in, the other codes are spent');
  const d = await T.requestLoginByName({ ...t.d, name: 'Jordan' });
  t.d.now += 16 * 6e4;
  assert.equal((await V.checkLogin({ ...t.d, email, code: d.code })).why, 'expired', 'after 15 minutes a code is dead');
});

await ok('codes: only the last three codes count', async () => {
  const t = rig();
  const codes = [];
  for (let i = 0; i < 4; i++) codes.push((await T.requestLoginByName({ ...t.d, name: 'Laura' })).code);
  const email = 'laura.lefevre@cereallovers.lu';
  if (!new Set(codes.slice(1)).has(codes[0])) assert.equal((await V.checkLogin({ ...t.d, email, code: codes[0] })).ok, false, 'the fourth pushed the first out');
  assert.equal((await V.checkLogin({ ...t.d, email, code: codes[1] })).ok, true);
});

await ok('roster: seeded once from the settings, with names, admins and a colour each; then kept in storage', async () => {
  const t = rig();
  const list = await T.roster(t.store, t.cfg);
  assert.deepEqual(list.map((m) => m.name), ['Ivana', 'Laura', 'Jordan', 'Raoul']);
  assert.deepEqual(list.filter((m) => m.admin).map((m) => m.name), ['Ivana', 'Raoul']);
  assert.ok(list.every((m) => /^#[0-9a-f]{6}$/i.test(m.color)));
  await T.addMember(t.store, t.cfg, { name: 'Josy', email: 'Jocelyne.Rasoanjanahary@CerealLovers.lu ' });
  await T.removeMember(t.store, t.cfg, 'jordan.pompey@cereallovers.lu');
  const after = await T.roster(t.store, t.cfg);
  assert.deepEqual(after.map((m) => m.name), ['Ivana', 'Laura', 'Raoul', 'Josy']);
  assert.equal(after.find((m) => m.name === 'Josy').email, 'jocelyne.rasoanjanahary@cereallovers.lu');
});

await ok('roster: a preview starts with the whole team (Josy too) so Ivana can try every name', async () => {
  const cfg = V.settings({ VERCEL_ENV: 'preview', LEAD_SECRET: 's' });
  const list = await T.roster(memoryStore(), cfg);
  assert.deepEqual(list.map((m) => m.name), ['Ivana', 'Laura', 'Jordan', 'Josy', 'Raoul']);
});

await ok('names: hello@ is Raoul (Ivana, 14 Dec); "Raoul" or "hello" both find him; a team list saved with the old "hello@" name is renamed', async () => {
  const t = rig();
  const list = await T.roster(t.store, t.cfg);
  assert.equal(T.findByName(list, 'Raoul')?.email, 'hello@cereallovers.lu');
  assert.equal(T.findByName(list, 'hello')?.email, 'hello@cereallovers.lu');
  const old = rig();
  await old.store.hset('team', { 'ivana.thill@cereallovers.lu': JSON.stringify({ name: 'Ivana', admin: true, color: '#e05a52', at: 0 }),
    'hello@cereallovers.lu': JSON.stringify({ name: 'hello@', admin: true, color: '#5fc5bf', at: 1 }) });
  const fixed = await T.roster(old.store, old.cfg);
  assert.deepEqual(fixed.map((m) => m.name), ['Ivana', 'Raoul']);
  assert.equal(JSON.parse((await old.store.hgetall('team'))['hello@cereallovers.lu']).name, 'Raoul', 'saved, so the bubbles and the log say Raoul');
  assert.equal(V.nameOf('hello@cereallovers.lu'), 'Raoul');
});

await ok('roster: an admin cannot remove the last admin, and nobody can add an address outside @cereallovers.lu', async () => {
  const t = rig({ VOUCHER_TEAM: 'ivana.thill@cereallovers.lu', VOUCHER_ADMINS: 'ivana.thill@cereallovers.lu' });
  await T.roster(t.store, t.cfg);
  assert.equal((await T.removeMember(t.store, t.cfg, 'ivana.thill@cereallovers.lu')).ok, false);
  assert.equal((await T.addMember(t.store, t.cfg, { name: 'Eve', email: 'eve@gmail.com' })).ok, false);
  assert.equal((await T.addMember(t.store, t.cfg, { name: '', email: 'x@cereallovers.lu' })).ok, false);
});

await ok('login by name: the 6-digit code goes to that person\'s address; an unknown name sends nothing', async () => {
  const t = rig();
  const r = await T.requestLoginByName({ ...t.d, name: ' laura ' });
  assert.equal(r.sent, true);
  assert.equal(t.sent.length, 1);
  assert.equal(t.sent[0].to, 'laura.lefevre@cereallovers.lu');
  assert.match(t.sent[0].subject, /\d{3} \d{3}/);
  const no = await T.requestLoginByName({ ...t.d, name: 'Bob' });
  assert.equal(no.sent, false);
  assert.equal(t.sent.length, 1);
  const c = await V.checkLogin({ ...t.d, email: r.member.email, code: r.code });
  assert.equal(c.ok, true);
});

await ok('preview mail: every message goes to ivana.thill@ only, marked with who it was for', async () => {
  const sent = [];
  const send = T.guardMail(async (m) => { sent.push(m); return { id: 'x' }; }, V.settings({ VERCEL_ENV: 'preview', LEAD_SECRET: 's' }));
  await send({ from: 'a@cereallovers.lu', to: 'laura.lefevre@cereallovers.lu', cc: 'hello@cereallovers.lu', bcc: 'x@y.z', subject: 'Ton code', html: '<p>hi</p>' });
  await send({ to: ['client@gmail.com', 'other@gmail.com'], subject: 'Votre bon', html: '' });
  assert.deepEqual(sent.map((m) => m.to), ['ivana.thill@cereallovers.lu', 'ivana.thill@cereallovers.lu']);
  assert.equal(sent[0].cc, undefined);
  assert.equal(sent[0].bcc, undefined);
  assert.equal(sent[0].subject, '[TEST → laura.lefevre@cereallovers.lu] Ton code');
  assert.equal(sent[1].subject, '[TEST → client@gmail.com, other@gmail.com] Votre bon');
  const live = []; const lsend = T.guardMail(async (m) => { live.push(m); }, V.settings({ VERCEL_ENV: 'production', LEAD_SECRET: 's' }));
  await lsend({ to: 'client@gmail.com', subject: 'Votre bon' });
  assert.equal(live[0].to, 'client@gmail.com');
});

await ok('preview login (team test week): the code goes to the person\'s own inbox, nothing else leaves', async () => {
  const store = memoryStore(), sent = [];
  const cfg = V.settings({ VERCEL_ENV: 'preview', LEAD_SECRET: 's', VERCEL_BRANCH_URL: 'x-git-workspace.vercel.app', VERCEL_AUTOMATION_BYPASS_SECRET: 'bp' });
  const send = T.guardMail(async (m) => { sent.push(m); return { id: 'x' }; }, cfg);
  const r = await T.requestLoginByName({ store, send, cfg, now: T0, name: 'Laura' });
  assert.equal(r.sent, true);
  assert.equal(sent[0].to, 'laura.lefevre@cereallovers.lu');
  assert.doesNotMatch(sent[0].subject, /TEST/);
  assert.match(flat(sent[0].text), /\d{3} \d{3}/);
  assert.doesNotMatch(sent[0].html + sent[0].text, /bypass|bp&/);      // the Vercel bypass never leaves Ivana's inbox
  await T.requestLoginByName({ store, send, cfg, now: T0, name: 'Ivana' });
  assert.equal(sent[1].to, 'ivana.thill@cereallovers.lu');
  assert.match(sent[1].html, /x-vercel-protection-bypass=bp/);
  // a "login" mark on mail for anyone outside the team changes nothing
  await send({ kind: 'login', to: 'client@gmail.com', cc: 'laura.lefevre@cereallovers.lu', subject: 'x', html: '' });
  await send({ kind: 'login', to: ['laura.lefevre@cereallovers.lu', 'client@gmail.com'], subject: 'y', html: '' });
  assert.deepEqual(sent.slice(2).map((m) => m.to), ['ivana.thill@cereallovers.lu', 'ivana.thill@cereallovers.lu']);
  assert.equal(sent[2].cc, undefined);
});

await ok('session: 90 days, the whole site path; taken off the roster = out at once', async () => {
  const t = rig();
  const list = await T.roster(t.store, t.cfg);
  const s = V.makeSession('laura.lefevre@cereallovers.lu', t.cfg, T0);
  const ck = 'cl_team=' + s;
  assert.equal(V.readSession(ck, t.cfg, T0, list)?.name, 'Laura');
  assert.equal(V.readSession(ck, t.cfg, T0 + 91 * 864e5, list), null);
  await T.removeMember(t.store, t.cfg, 'laura.lefevre@cereallovers.lu');
  assert.equal(V.readSession(ck, t.cfg, T0, await T.roster(t.store, t.cfg)), null);
  assert.match(V.sessionCookie(s), /^cl_team=.+; Path=\/; Max-Age=7776000; HttpOnly; Secure; SameSite=Lax$/);
});

console.log('team desk: vouchers');
const ME = { email: 'laura.lefevre@cereallovers.lu', name: 'Laura', admin: false };
const FORM = { offer: 'hobby', theme: 'latte', from: 'Tom', to: 'Marie', message: 'pour ton premier cœur', lang: 'fr', pay: 'virement', paidOn: '2026-12-12', payName: 'Tom Muller', email: 'tom@example.com' };
async function stock(t, codes) { await V.importCodes({ ...t.d, codes, value: '1 cours barista Hobby · 175 €', kind: 'course', batch: 'T', by: 'test' }); }

await ok('generator: without "payment seen" it is only a waiting order, with no code at all', async () => {
  const t = rig();
  const r = await D.createOrder(t.d, { ...FORM }, ME);
  assert.equal(r.ok, true);
  assert.equal(r.voucher, undefined);
  assert.match(r.order.id, /^A[0-9A-Z]{6}$/);
  assert.equal(r.order.status, 'waiting');
  assert.equal((await V.listVouchers(t.store)).length, 0);
  const rows = await D.register(t.d, {});
  assert.deepEqual(rows.map((x) => [x.type, x.state, x.to]), [['order', 'waiting', 'Marie']]);
});

await ok('generator: payment seen + Hobby takes the oldest stock code first, then makes new ones', async () => {
  const t = rig();
  await stock(t, ['CL-2222-3333', 'CL-4444-5555']);
  const a = await D.createOrder(t.d, { ...FORM, seen: '1' }, ME);
  const b = await D.createOrder(t.d, { ...FORM, seen: '1' }, ME);
  const c = await D.createOrder(t.d, { ...FORM, seen: '1' }, ME);
  assert.deepEqual([a.voucher.code, b.voucher.code], ['CL-2222-3333', 'CL-4444-5555']);
  assert.match(c.voucher.code, /^CL-[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$/);
  assert.notEqual(c.voucher.code, 'CL-2222-3333');
  assert.equal(V.state(a.voucher, t.d.now), 'valid');
  assert.equal(a.voucher.to, 'Marie');
  assert.equal(a.voucher.value, '1 cours Hobby · latte art');
  assert.equal(a.voucher.soldBy, 'Laura');
  const m = await D.createOrder(t.d, { ...FORM, offer: 'montant', amount: '50', seen: '1' }, ME);
  assert.equal(m.voucher.value, '50 €');
  assert.notEqual(m.voucher.code, c.voucher.code);
});

await ok('generator: valid 3 months after the payment, to the end of that month (Ivana, 13 Dec 2026)', async () => {
  const t = rig();
  const r = await D.createOrder(t.d, { ...FORM, paidOn: '2026-12-10', seen: '1' }, ME);
  assert.equal(Number(r.voucher.validUntil), Date.parse('2027-03-31T23:59:59+02:00'), '10 Dec -> 31 March');
  const eom = await D.createOrder(t.d, { ...FORM, paidOn: '2026-11-30', seen: '1' }, ME);
  assert.equal(Number(eom.voucher.validUntil), Date.parse('2027-02-28T23:59:59+01:00'), '30 Nov -> 28 Feb, not 2 Mar');
});

await ok('payment: at the counter, by Wero or by bank transfer (Ivana, 13 Dec 2026)', async () => {
  assert.deepEqual(Object.keys(D.PAYS), ['comptoir', 'wero', 'virement']);
  const t = rig();
  const r = await D.createOrder(t.d, { ...FORM, pay: 'wero', seen: '1' }, ME);
  assert.equal(r.voucher.pay, 'wero');
  assert.match(P.deskPage(ME, { rows: [], counts: {}, now: T0 }), /value="wero"/, 'the generator offers Wero');
  assert.match(P.orderPage(ME, { o: { id: 'OX', status: 'waiting', offer: 'hobby', from: 'Tom', to: 'Marie', pay: '', createdAt: T0, createdBy: 'Ivana' }, now: T0 }), /value="wero"/, 'so does the waiting order');
});

await ok('generator: two people take the last stock code at the same moment → two different codes', async () => {
  const t = rig();
  await stock(t, ['CL-6666-7777']);
  const [a, b] = await Promise.all([D.createOrder(t.d, { ...FORM, seen: '1' }, ME), D.createOrder(t.d, { ...FORM, seen: '1' }, ME)]);
  assert.notEqual(a.voucher.code, b.voucher.code);
  assert.ok([a.voucher.code, b.voucher.code].includes('CL-6666-7777'));
});

await ok('generator: refuses what makes no sense (no name at all, a payment date in the future, an amount of 0)', async () => {
  const t = rig();
  assert.equal((await D.createOrder(t.d, { ...FORM, to: '', from: '' }, ME)).why, 'names');
  assert.equal((await D.createOrder(t.d, { ...FORM, paidOn: '2026-12-20', seen: '1' }, ME)).why, 'date');
  assert.equal((await D.createOrder(t.d, { ...FORM, offer: 'montant', amount: '0', seen: '1' }, ME)).why, 'amount');
  assert.equal((await D.createOrder(t.d, { ...FORM, offer: 'nope' }, ME)).why, 'offer');
  const long = await D.createOrder(t.d, { ...FORM, to: 'x'.repeat(500), message: 'y'.repeat(900), seen: '1' }, ME);
  assert.equal(long.voucher.to.length, 80);
  assert.equal(long.voucher.message.length, 300);
});

await ok('waiting order → payment arrives → the voucher is made then, valid one year from that payment', async () => {
  const t = rig();
  const r = await D.createOrder(t.d, { ...FORM, paidOn: '' }, ME);
  const p = await D.markPaid(t.d, r.order.id, { pay: 'virement', paidOn: '2026-12-12', payName: 'T MULLER', seen: '1' }, { ...ME, name: 'Jordan' });
  assert.equal(p.ok, true);
  assert.equal(p.voucher.to, 'Marie');
  assert.equal(p.voucher.pay, 'virement');
  assert.equal(p.voucher.soldBy, 'Jordan');
  assert.equal(p.voucher.orderId, r.order.id);
  assert.equal((await D.markPaid(t.d, r.order.id, { seen: '1', paidOn: '2026-12-12' }, ME)).ok, false, 'only once');
  const rows = await D.register(t.d, {});
  assert.deepEqual(rows.map((x) => [x.type, x.state]), [['voucher', 'valid']]);
  assert.equal((await D.markPaid(t.d, 'A000000', { seen: '1' }, ME)).ok, false);
});

await ok('list: filters (waiting / valid / used / stock) and a search by name or code; stats count it all', async () => {
  const t = rig();
  await stock(t, ['CL-2222-3333', 'CL-4444-5555', 'CL-6666-7777']);
  const a = await D.createOrder(t.d, { ...FORM, seen: '1' }, ME);
  await D.createOrder(t.d, { ...FORM, to: 'Paul', seen: '1' }, ME);
  await D.createOrder(t.d, { ...FORM, to: 'Zoé' }, ME);
  await V.useVoucher({ ...t.d, code: a.voucher.code, by: 'Laura' });
  assert.deepEqual((await D.register(t.d, { f: 'used' })).map((x) => x.to), ['Marie']);
  assert.deepEqual((await D.register(t.d, { f: 'valid' })).map((x) => x.to), ['Paul']);
  assert.deepEqual((await D.register(t.d, { f: 'waiting' })).map((x) => x.to), ['Zoé']);
  assert.equal((await D.register(t.d, { f: 'stock' })).length, 1);
  assert.deepEqual((await D.register(t.d, { q: 'zoe' })).map((x) => x.to), ['Zoé']);
  assert.deepEqual((await D.register(t.d, { q: a.voucher.code.slice(3, 7).toLowerCase() })).map((x) => x.to), ['Marie']);
  const s = await D.stats(t.d);
  assert.deepEqual([s.waiting, s.valid, s.used, s.stock], [1, 1, 1, 1]);
});

console.log('team desk: calendar and bookings');
const COURSES = { sessions: [
  { course: 'hobby', start: '2026-12-19', time: '09:30–12:30' }, { course: 'hobby', start: '2027-01-09', time: '09:30–12:30' },
  { course: 'pro', start: '2027-01-18', end: '2027-01-19', time: '09:00–12:00' }, { course: 'hobby', start: '2026-11-14' } ] };

await ok('calendar: course dates from the course file, from today on, Hobby with 8 places by default', async () => {
  const t = rig();
  const s = await D.calendar(t.d, COURSES);
  assert.deepEqual(s.map((x) => [x.date, x.course, x.places]), [['2026-12-19', 'hobby', 8], ['2027-01-09', 'hobby', 8], ['2027-01-18', 'pro', 0]]);
  await D.setPlaces(t.d, '2027-01-09', '10');
  assert.equal((await D.calendar(t.d, COURSES))[1].places, 10);
});

await ok('booking: a voucher booked on a Saturday; full date warns first and saves when confirmed', async () => {
  const t = rig();
  const v = (await D.createOrder(t.d, { ...FORM, seen: '1' }, ME)).voucher;
  await D.setPlaces(t.d, '2027-01-09', '3');
  const a = await D.book(t.d, COURSES, { date: '2027-01-09', name: 'Marie', people: '2', code: v.code }, ME);
  assert.equal(a.ok, true);
  assert.equal((await V.getVoucher(t.store, v.code)).bookedFor, '2027-01-09');
  const full = await D.book(t.d, COURSES, { date: '2027-01-09', name: 'Anna', people: '2' }, ME);
  assert.deepEqual([full.ok, full.why, full.taken, full.places], [false, 'full', 2, 3]);
  const forced = await D.book(t.d, COURSES, { date: '2027-01-09', name: 'Anna', people: '2', sure: '1' }, ME);
  assert.equal(forced.ok, true);
  const day = await D.bookingsOn(t.d, '2027-01-09');
  assert.deepEqual([day.taken, day.list.map((b) => b.name)], [4, ['Marie', 'Anna']]);
  assert.equal((await D.book(t.d, COURSES, { date: '2027-01-10', name: 'X' }, ME)).why, 'date');
  assert.equal((await D.book(t.d, COURSES, { date: '2027-01-18', name: 'X' }, ME)).why, 'date', 'Pro is booked at House of Training');
});

await ok('booking: moving a voucher to another Saturday frees the first one; cancelling frees it too', async () => {
  const t = rig();
  const v = (await D.createOrder(t.d, { ...FORM, seen: '1' }, ME)).voucher;
  await D.book(t.d, COURSES, { date: '2026-12-19', name: 'Marie', code: v.code }, ME);
  await D.book(t.d, COURSES, { date: '2027-01-09', name: 'Marie', code: v.code }, ME);
  assert.equal((await D.bookingsOn(t.d, '2026-12-19')).taken, 0);
  assert.equal((await D.bookingsOn(t.d, '2027-01-09')).taken, 1);
  const id = (await D.bookingsOn(t.d, '2027-01-09')).list[0].id;
  assert.equal((await D.unbook(t.d, id, ME)).ok, true);
  assert.equal((await D.bookingsOn(t.d, '2027-01-09')).taken, 0);
  assert.equal((await V.getVoucher(t.store, v.code)).bookedFor, '');
});

console.log('team desk: the pages');
const SITE = 'https://www.cereallovers.lu';
function wire(t) { t.d.desk = (req) => R.handleDesk(req, t.d); t.d.deskVoucher = (me, code, q) => R.voucherView(t.d, me, code, q); return t; }
async function hit(t, path, { method = 'GET', form, cookie, origin = SITE, site } = {}) {
  const headers = { 'x-real-ip': '1.2.3.4' };
  if (site) headers['sec-fetch-site'] = site;
  if (cookie) headers.cookie = cookie;
  let body;
  if (form) { headers['content-type'] = 'application/x-www-form-urlencoded'; body = new URLSearchParams(form).toString(); if (origin) headers.origin = origin; }
  const req = new Request(SITE + path, { method, headers, body });
  const r = path.startsWith('/bon') ? await V.handle(req, t.d) : await R.handleDesk(req, t.d);
  const text = r.status === 303 ? '' : flat(await r.text());
  return { status: r.status, text, location: r.headers.get('location'), setCookie: r.headers.get('set-cookie'), setCookies: r.headers.getSetCookie(), type: r.headers.get('content-type') };
}
async function enter(t, name = 'Laura') {
  const before = t.sent.length;
  const a = await hit(t, '/equipe', { method: 'POST', form: { op: 'login', name } });
  assert.match(a.text, new RegExp('Regarde tes e-mails, ' + name));
  const code = t.sent.slice(before).pop().subject.replace(/\D/g, '');
  const r = await hit(t, '/equipe', { method: 'POST', form: { op: 'code', name: name.toLowerCase(), code6: code } });
  assert.equal(r.status, 303);
  return r.setCookie.split(';')[0];
}

await ok('pages: the door asks your name (team bubbles on a phone used before); the code by e-mail lets you in for 90 days', async () => {
  const t = wire(rig());
  const door = await hit(t, '/equipe', { cookie: 'cl_hi=1' });
  assert.match(door.text, /Salut ! C’est qui/);
  for (const n of ['Ivana', 'Laura', 'Jordan']) assert.match(door.text, new RegExp('data-name="' + n + '"'));
  const before = t.sent.length;
  await hit(t, '/equipe', { method: 'POST', form: { op: 'login', name: ' laura ' } });
  const code = t.sent[before].subject.replace(/\D/g, '');
  const wrong = await hit(t, '/equipe', { method: 'POST', form: { op: 'code', name: 'Laura', code6: code === '000000' ? '111111' : '000000' } });
  assert.equal(wrong.status, 403);
  const r = await hit(t, '/equipe', { method: 'POST', form: { op: 'code', name: 'Laura', code6: code, next: '/equipe/calendrier' } });
  assert.equal(r.location, '/equipe/calendrier');
  assert.match(r.setCookies[0], /^cl_team=.+; Path=\/; Max-Age=7776000; HttpOnly; Secure; SameSite=Lax$/);
  const evil = await hit(t, '/equipe', { method: 'POST', form: { op: 'code', name: 'Laura', code6: code, next: 'https://evil.example' } });
  assert.notEqual(evil.location, 'https://evil.example');
  const home = await hit(t, '/equipe', { cookie: r.setCookie.split(';')[0] });
  assert.match(home.text, /(Bonjour|Bon après-midi|Bonsoir) Laura/);
  assert.match(home.text, /attendent le paiement/);
});

// Ivana, 16 Dec: a name that is not on the team used to get "look at your e-mails" with nothing sent
await ok('pages: a name that is not on the team is told so, back at the door, and no e-mail goes out', async () => {
  const t = wire(rig());
  const a = await hit(t, '/equipe', { method: 'POST', form: { op: 'login', name: 'Jocelyn' } });
  assert.doesNotMatch(a.text, /Regarde tes e-mails/);
  assert.match(a.text, /Je ne trouve pas « Jocelyn » dans l’équipe/);
  assert.match(a.text, /Salut ! C’est qui/);
  assert.equal(t.sent.length, 0);
});

await ok('team page: when each person last asked for a code and last got in (Ivana, 16 Dec)', async () => {
  const t = wire(rig());
  await enter(t, 'Laura');                                                     // asked + got in
  await hit(t, '/equipe', { method: 'POST', form: { op: 'login', name: 'Jordan' } });   // asked, never typed it
  const ck = await enter(t, 'Ivana');
  t.d.now = T0 + 3 * 3600e3;
  const page = await hit(t, '/equipe/equipe', { cookie: ck });
  const row = (n) => page.text.split('<div class="m">').find((r) => r.includes('<b>' + n + '</b>')) || '';
  assert.match(row('Laura'), /Dernière connexion : aujourd’hui \d\d:\d\d/);
  assert.doesNotMatch(row('Laura'), /Code demandé/);                          // used it: nothing pending
  assert.match(row('Jordan'), /Dernière connexion : jamais/);
  assert.match(row('Jordan'), /Code demandé : aujourd’hui \d\d:\d\d/);
  assert.match(row('Raoul'), /Dernière connexion : jamais/);
  assert.doesNotMatch(row('Raoul'), /Code demandé/);
});

await ok('pages (Ivana, 16 Dec): the code page says which inbox it went to (hidden in part), that it is quick, and to look in junk mail', async () => {
  const t = wire(rig());
  const a = await hit(t, '/equipe', { method: 'POST', form: { op: 'login', name: 'Raoul' } });
  assert.match(a.text, /hel…@cereallovers\.lu/);
  assert.doesNotMatch(a.text, /hello@cereallovers\.lu/);
  assert.match(a.text, /indésirables/);
  assert.match(a.text, /Pas besoin d’en redemander/);
  const w = await hit(t, '/equipe', { method: 'POST', form: { op: 'code', name: 'Raoul', code6: '000000' } });
  assert.match(w.text, /hel…@cereallovers\.lu/);
});

await ok('test copy wording (16 Dec): it never says a login code goes to Ivana, because each person gets their own', async () => {
  const t = wire(rig({ VERCEL_ENV: 'preview', VOUCHER_TEAM: '' }));
  const door = await hit(t, '/equipe');
  const code = await hit(t, '/equipe', { method: 'POST', form: { op: 'login', name: 'Raoul' } });
  for (const page of [door.text, code.text]) {
    assert.doesNotMatch(page, /code arrive chez Ivana|il arrive chez Ivana|tous les e-mails partent chez Ivana/);
    assert.match(page, /Copie de test/);
  }
  assert.match(door.text, /ton code arrive dans ta propre boîte/);
  assert.equal(t.sent.at(-1).to, 'hello@cereallovers.lu', 'and it really does go to his own inbox');
});

await ok('code e-mail (Ivana, 16 Dec): one big button to our site, which opens the code box already filled in', async () => {
  const t = wire(rig());
  await hit(t, '/equipe', { method: 'POST', form: { op: 'login', name: 'Raoul' } });
  const m = t.sent.at(-1), code = m.subject.replace(/\D/g, '');
  const href = (m.html.match(/<a href="([^"]+)"[^>]*>Entrer dans l’espace équipe<\/a>/) || [])[1] || '';
  assert.equal(href, 'https://www.cereallovers.lu/equipe?pour=Raoul#c=' + code, 'the button: our own address, his name, the code after #');
  assert.doesNotMatch(m.html + m.text, /vercel\.app|claude\.ai/);
  assert.match(m.text, /Pour entrer, ouvre ce lien :\nhttps:\/\/www\.cereallovers\.lu\/equipe\?pour=Raoul#c=\d{6}/);
  assert.match(m.text, /Ou tape ce code : \d{3} \d{3}/);
  const page = await hit(t, '/equipe?pour=Raoul');                          // what the button opens
  assert.match(page.text, /Regarde tes e-mails, Raoul/);
  assert.match(page.text, /class="six"/);
  const js = readFileSync(new URL('../../cereallovers-preview/desk/desk.js', import.meta.url), 'utf8');
  assert.match(js, /location\.hash/);
  assert.match(js, /replaceState/, 'and the code is wiped from the address bar');
});

await ok('pages: generator + list side by side; unpaid → waiting list, paid → the voucher page with its card and QR', async () => {
  const t = wire(rig());
  const ck = await enter(t);
  const page = await hit(t, '/equipe/bons', { cookie: ck });
  assert.match(page.text, /id="gen"/);
  assert.match(page.text, /La liste/);
  const w = await hit(t, '/equipe', { method: 'POST', cookie: ck, form: { op: 'create', ...FORM } });
  assert.equal(w.location, '/equipe/bons?f=waiting&ok=waiting');
  assert.match((await hit(t, '/equipe/bons?f=waiting', { cookie: ck })).text, /chip waiting">en attente/);
  const p = await hit(t, '/equipe', { method: 'POST', cookie: ck, form: { op: 'create', ...FORM, seen: '1' } });
  const code = p.location.match(/^\/bon\/(CL-[A-Z0-9-]+)\?ok=new$/)[1];
  const v = await hit(t, '/bon/' + code + '?ok=new', { cookie: ck });
  assert.match(v.text, /Bon créé/);
  const card = JSON.parse(v.text.match(/<script type="application\/json" id="card-data">(.*?)<\/script>/)[1]);
  assert.equal(card.code, code);
  assert.equal(card.to, 'Marie');
  assert.ok(card.qr.length >= 21 && card.qr.every((row) => /^[01]+$/.test(row) && row.length === card.qr.length));
  const bad = await hit(t, '/equipe', { method: 'POST', cookie: ck, form: { op: 'create', ...FORM, to: '', from: '' } });
  assert.equal(bad.status, 400);
  assert.match(bad.text, /au moins un nom/);
  const pub = await hit(t, '/bon/' + code);
  assert.match(pub.text, /This voucher is valid/);
  assert.doesNotMatch(pub.text, /Tom/, 'the public page never shows who gave it');
});

await ok('pages: the voucher itself never says how it was paid; only the team page shows Wero', async () => {
  const t = wire(rig());
  const ck = await enter(t);
  const p = await hit(t, '/equipe', { method: 'POST', cookie: ck, form: { op: 'create', ...FORM, pay: 'wero', seen: '1' } });
  const code = p.location.match(/^\/bon\/(CL-[A-Z0-9-]+)\?ok=new$/)[1];
  const v = await hit(t, '/bon/' + code, { cookie: ck });
  assert.match(v.text, /<td>Payé<\/td><td>Wero/);
  const card = JSON.parse(v.text.match(/<script type="application\/json" id="card-data">(.*?)<\/script>/)[1]);
  assert.doesNotMatch(JSON.stringify(card), /wero/i, 'not on the card');
  assert.doesNotMatch((await hit(t, '/bon/' + code)).text, /wero/i, 'not on the public scan page');
});

await ok('rule (Ivana, 14 Dec): ANY team member can scan and check, approve a payment, send to the client and use it; a guest scan only shows the state', async () => {
  const t = wire(rig());
  const ck = await enter(t, 'Jordan');                                   // Jordan is not an admin
  const w = await hit(t, '/equipe', { method: 'POST', cookie: ck, form: { op: 'create', ...FORM, paidOn: '' } });
  const id = w.location.match(/f=waiting/) ? (await D.register(t.d, { f: 'waiting' }))[0].id : null;
  assert.ok(id, 'a waiting order');
  const ok2 = await hit(t, '/equipe', { method: 'POST', cookie: ck, form: { op: 'paid', id, pay: 'virement', paidOn: '2026-12-12', payName: 'T MULLER', seen: '1' } });
  const code = ok2.location.split('/')[2].split('?')[0];
  assert.match(ok2.location, /\?ok=new$/, 'approved by Jordan: the voucher exists');
  const img = Buffer.alloc(300, 7).toString('base64');
  assert.match((await hit(t, '/equipe', { method: 'POST', cookie: ck, form: { op: 'send', code, to: 'tom@example.com', lang: 'fr', png: img, pdf: img } })).text, /"ok":true/, 'sent to the client by Jordan');
  const guest = (await hit(t, '/bon/' + code)).text;
  assert.doesNotMatch(guest, /name="op" value="use"/, 'a guest cannot use it');
  assert.doesNotMatch(guest, /Plus d’options/, 'nor see the team options');
  assert.match((await hit(t, '/bon/' + code, { cookie: ck })).text, /Utiliser ce bon/);
  await hit(t, '/equipe', { method: 'POST', cookie: ck, form: { op: 'use', code } });
  assert.equal((await V.getVoucher(t.store, code)).usedBy, 'Jordan');
  assert.equal((await hit(t, '/equipe/equipe', { cookie: ck })).status, 403, 'the team list itself stays with the admins');
  assert.ok(await enter(t, 'Raoul'), 'Raoul (hello@) logs in by his name');
});

await ok('go-live guard: /equipe is served by the desk here, never redirected (main has a test-week redirect to this copy that must go)', async () => {
  const { readFile } = await import('node:fs/promises');
  const vj = JSON.parse(await readFile(new URL('../../cereallovers-preview/vercel.json', import.meta.url), 'utf8'));
  assert.equal((vj.redirects || []).filter((r) => /^\/equipe/.test(r.source)).length, 0, 'delete the /equipe redirect when the desk goes live');
  assert.ok((vj.rewrites || []).some((r) => r.source === '/equipe'), '/equipe is the team desk');
});

await ok('pages: send mails the card (PNG + PDF) from bons@, reply-to the team member; refused without the picture', async () => {
  const t = wire(rig());
  const ck = await enter(t);
  const code = (await hit(t, '/equipe', { method: 'POST', cookie: ck, form: { op: 'create', ...FORM, seen: '1' } })).location.split('/')[2].split('?')[0];
  const img = Buffer.alloc(300, 7).toString('base64');
  const before = t.sent.length;
  const r = await hit(t, '/equipe', { method: 'POST', cookie: ck, form: { op: 'send', code, to: 'tom@example.com', lang: 'fr', png: img, pdf: img } });
  assert.equal(r.status, 200);
  assert.match(r.text, /"ok":true/);
  const m = t.sent[before];
  assert.deepEqual([m.to, m.replyTo, m.from, m.subject], ['tom@example.com', 'laura.lefevre@cereallovers.lu', 'Cereal Lovers <bons@cereallovers.lu>', 'Votre bon cadeau Cereal Lovers']);
  assert.deepEqual(m.attachments.map((a) => a.filename), [`bon-cereal-lovers-${code}.png`, `bon-cereal-lovers-${code}.pdf`]);
  assert.match(m.text, new RegExp('Votre code : ' + code));
  assert.equal((await V.getVoucher(t.store, code)).sentTo, 'tom@example.com');
  const no = await hit(t, '/equipe', { method: 'POST', cookie: ck, form: { op: 'send', code, to: 'tom@example.com', png: '', pdf: '' } });
  assert.equal(no.status, 400);
});

await ok('pages: use (once) from the voucher page; booking a full Saturday asks first; calendar shows every course date', async () => {
  const t = wire(rig());
  const ck = await enter(t);
  const code = (await hit(t, '/equipe', { method: 'POST', cookie: ck, form: { op: 'create', ...FORM, seen: '1' } })).location.split('/')[2].split('?')[0];
  const cal = await hit(t, '/equipe/calendrier', { cookie: ck });
  const hob = R.loadCourses().sessions.filter((s) => s.course === 'hobby' && s.start >= '2026-12-12').length;
  assert.equal((cal.text.match(/class="hobby[^"]*" href="\/equipe\/jour\//g) || []).length, hob);
  assert.match(cal.text, /Pro<\/small>/);
  await hit(t, '/equipe', { method: 'POST', cookie: ck, form: { op: 'places', date: '2027-01-09', n: '1' } });
  const b1 = await hit(t, '/equipe', { method: 'POST', cookie: ck, form: { op: 'book', code, date: '2027-01-09', name: 'Marie', people: '1' } });
  assert.equal(b1.location, `/bon/${code}?ok=book`);
  const full = await hit(t, '/equipe', { method: 'POST', cookie: ck, form: { op: 'book', back: 'day', date: '2027-01-09', name: 'Anna', people: '1' } });
  assert.equal(full.status, 409);
  assert.match(full.text, /complet \(1\/1\)/);
  const forced = await hit(t, '/equipe', { method: 'POST', cookie: ck, form: { op: 'book', back: 'day', sure: '1', date: '2027-01-09', name: 'Anna', people: '1' } });
  assert.equal(forced.location, '/equipe/jour/2027-01-09?ok=book');
  const day = await hit(t, '/equipe/jour/2027-01-09', { cookie: ck });
  assert.match(day.text, /Marie/); assert.match(day.text, /Anna/); assert.match(day.text, /2\/1/);
  const u = await hit(t, '/equipe', { method: 'POST', cookie: ck, form: { op: 'use', code } });
  assert.equal(u.location, `/bon/${code}?ok=use`);
  assert.match((await hit(t, '/bon/' + code + '?ok=use', { cookie: ck })).text, /déjà utilisé/);
  assert.match((await hit(t, '/bon/' + code)).text, /already been used/);
});

await ok('pages: admins only for the team page; other sites cannot press buttons; /bon/equipe moved to /equipe', async () => {
  const t = wire(rig());
  const ck = await enter(t);
  assert.equal((await hit(t, '/equipe/equipe', { cookie: ck })).status, 403);
  const iv = await enter(t, 'Ivana');
  assert.match((await hit(t, '/equipe/equipe', { cookie: iv })).text, /Ajouter quelqu’un/);
  const add = await hit(t, '/equipe', { method: 'POST', cookie: iv, form: { op: 'member-add', name: 'Josy', email: 'jocelyne.rasoanjanahary@cereallovers.lu' } });
  assert.equal(add.location, '/equipe/equipe?ok=1');
  assert.ok((await T.roster(t.store, t.cfg)).some((m) => m.name === 'Josy'));
  const x = await hit(t, '/equipe', { method: 'POST', cookie: ck, origin: 'https://evil.example', form: { op: 'create', ...FORM, seen: '1' } });
  assert.equal(x.status, 403);
  assert.equal((await hit(t, '/bon/equipe')).location, '/equipe');
});

await ok('pages: a browser that sends Origin "null" from our own page still works; from elsewhere it does not', async () => {
  const t = wire(rig());
  const ck = await enter(t);
  const mine = await hit(t, '/equipe', { method: 'POST', cookie: ck, origin: 'null', site: 'same-origin', form: { op: 'create', ...FORM } });
  assert.equal(mine.status, 303);
  const theirs = await hit(t, '/equipe', { method: 'POST', cookie: ck, origin: 'null', site: 'cross-site', form: { op: 'create', ...FORM } });
  assert.equal(theirs.status, 403);
  const bare = await hit(t, '/equipe', { method: 'POST', cookie: ck, origin: 'null', form: { op: 'create', ...FORM } });
  assert.equal(bare.status, 403);
  const page = await R.handleDesk(new Request(SITE + '/equipe'), t.d);
  assert.equal(page.headers.get('referrer-policy'), 'same-origin');
  const pub = await V.handle(new Request(SITE + '/bon'), t.d);
  assert.equal(pub.headers.get('referrer-policy'), 'same-origin');
});

console.log('team desk: fixes after the review');

await ok('login: someone an admin adds later (not in the settings) can log in with their code', async () => {
  const t = wire(rig({ VOUCHER_TEAM: 'ivana.thill@cereallovers.lu', VOUCHER_ADMINS: 'ivana.thill@cereallovers.lu' }));
  await T.roster(t.store, t.cfg);
  await T.addMember(t.store, t.cfg, { name: 'Laura', email: 'laura.lefevre@cereallovers.lu' }, T0);
  const ck = await enter(t, 'Laura');
  assert.match((await hit(t, '/equipe', { cookie: ck })).text, /(Bonjour|Bon après-midi|Bonsoir) Laura/);
});

await ok('stock: a printed card (voucher 01) waits for payment with its own code; nobody else is sold that code', async () => {
  const t = rig();
  await stock(t, ['CL-2222-2222', 'CL-3333-3333', 'CL-4444-4444']);
  const g = await D.createOrder(t.d, { ...FORM, to: 'Georgiana', code: 'CL-2222-2222' }, ME);
  assert.equal(g.ok, true);
  assert.ok(g.order);
  const other = await D.createOrder(t.d, { ...FORM, seen: '1' }, ME);
  assert.equal(other.voucher.code, 'CL-3333-3333');
  const paid = await D.markPaid(t.d, g.order.id, { seen: '1', paidOn: '2026-12-12' }, ME);
  assert.equal(paid.voucher.code, 'CL-2222-2222');
  assert.equal(paid.voucher.to, 'Georgiana');
  const direct = await D.createOrder(t.d, { ...FORM, seen: '1', code: 'CL-4444-4444' }, ME);
  assert.equal(direct.voucher.code, 'CL-4444-4444');
  const again = await D.createOrder(t.d, { ...FORM, seen: '1', code: 'CL-2222-2222' }, ME);
  assert.equal(again.ok, false);
  assert.equal(again.why, 'taken');
  await stock(t, ['CL-5555-5555']);
  const c = await D.createOrder(t.d, { ...FORM, code: 'CL-5555-5555' }, ME);
  assert.equal((await D.register(t.d, { f: 'stock' })).length, 0);
  await D.cancelOrder(t.d, c.order.id, ME);
  assert.deepEqual((await D.register(t.d, { f: 'stock' })).map((r) => r.code), ['CL-5555-5555']);
});

await ok('stock pages: a stock code\'s page offers "sell this code"; the generator then carries that code', async () => {
  const t = wire(rig());
  const ck = await enter(t);
  await stock(t, ['CL-2222-2222']);
  const page = await hit(t, '/bon/CL-2222-2222', { cookie: ck });
  assert.match(page.text, /href="\/equipe\/bons\?code=CL-2222-2222#nouveau"/);
  const gen = await hit(t, '/equipe/bons?code=CL-2222-2222', { cookie: ck });
  assert.match(gen.text, /name="code" value="CL-2222-2222"/);
});

await ok('import: an admin pastes the batch list in the desk; codes go to the stock, only counts come back; others cannot', async () => {
  const t = wire(rig());
  const admin = await enter(t, 'Ivana');
  assert.match((await hit(t, '/equipe/equipe', { cookie: admin })).text, /name="op" value="import"/);
  const r = await hit(t, '/equipe', { method: 'POST', cookie: admin, form: { op: 'import', codes: 'n;code\n1;CL-6666-6666\n2;cl 7777 7777' } });
  assert.equal(r.status, 303);
  assert.match(r.location, /added=2/);
  assert.doesNotMatch(r.location, /CL-/);
  assert.deepEqual((await D.register(t.d, { f: 'stock' })).map((x) => x.code).sort(), ['CL-6666-6666', 'CL-7777-7777']);
  const laura = await enter(t, 'Laura');
  assert.equal((await hit(t, '/equipe', { method: 'POST', cookie: laura, form: { op: 'import', codes: 'CL-8888-8888' } })).status, 403);
});

await ok('print: the printed list hides the end of every code', async () => {
  const t = wire(rig());
  const ck = await enter(t);
  await stock(t, ['CL-2222-3333']);
  const p = await hit(t, '/equipe/bons?f=stock', { cookie: ck });
  assert.match(p.text, /class="prt">CL-2222-••••</);
  const css = readFileSync(new URL('../../cereallovers-preview/desk/desk.css', import.meta.url), 'utf8');
  assert.match(css, /\.prt\{display:none\}/);
  assert.match(css, /@media print\{[^}]*\.scr\{display:none\}/);
});

await ok('door: a stranger sees no team names; a phone that logged in before gets the bubbles; a preview shows them', async () => {
  const t = wire(rig());
  const door = await hit(t, '/equipe');
  assert.doesNotMatch(door.text, /data-name=/);
  assert.doesNotMatch(door.text, /Jordan/);
  assert.match((await hit(t, '/equipe', { cookie: 'cl_hi=1' })).text, /data-name="Jordan"/);
  await hit(t, '/equipe', { method: 'POST', form: { op: 'login', name: 'Laura' } });
  const code = t.sent.pop().subject.replace(/\D/g, '');
  const r = await hit(t, '/equipe', { method: 'POST', form: { op: 'code', name: 'Laura', code6: code } });
  assert.match(r.setCookies[0], /^cl_team=.+; Path=\/; Max-Age=7776000; HttpOnly; Secure; SameSite=Lax$/);
  assert.ok(r.setCookies.some((c) => /^cl_hi=1; Path=\/equipe;/.test(c)));
  const prev = wire(rig({ VERCEL_ENV: 'preview' }));
  assert.match((await hit(prev, '/equipe')).text, /data-name="Laura"/);
});

await ok('door: too many wrong codes from one place stops further tries, even for another name', async () => {
  const t = wire(rig());
  for (const n of ['Ivana', 'Jordan', 'hello']) {
    await hit(t, '/equipe', { method: 'POST', form: { op: 'login', name: n } });
    const right = t.sent[t.sent.length - 1].subject.replace(/\D/g, '');
    for (let i = 0; i < 4; i++) await hit(t, '/equipe', { method: 'POST', form: { op: 'code', name: n, code6: right === '000000' ? '111111' : '000000' } });
  }
  await hit(t, '/equipe', { method: 'POST', form: { op: 'login', name: 'Laura' } });
  const code = t.sent[t.sent.length - 1].subject.replace(/\D/g, '');
  const r = await hit(t, '/equipe', { method: 'POST', form: { op: 'code', name: 'Laura', code6: code } });
  assert.equal(r.status, 403);
});

await ok('log out everywhere: an admin cuts off all of someone\'s phones; re-adding a removed member does not bring old phones back', async () => {
  const t = wire(rig());
  const laura = await enter(t, 'Laura');
  const admin = await enter(t, 'Ivana');
  assert.match((await hit(t, '/equipe/equipe', { cookie: admin })).text, /name="op" value="member-out"/);
  t.d.now = T0 + 60000;
  await hit(t, '/equipe', { method: 'POST', cookie: admin, form: { op: 'member-out', email: 'laura.lefevre@cereallovers.lu' } });
  assert.match((await hit(t, '/equipe', { cookie: laura })).text, /Salut ! C’est qui/);
  assert.match((await hit(t, '/equipe', { cookie: admin })).text, /Ivana/);
  const laura2 = await enter(t, 'Laura');
  assert.match((await hit(t, '/equipe', { cookie: laura2 })).text, /(Bonjour|Bon après-midi|Bonsoir) Laura/);
  t.d.now = T0 + 120000;
  await T.removeMember(t.store, t.cfg, 'laura.lefevre@cereallovers.lu');
  await T.addMember(t.store, t.cfg, { name: 'Laura', email: 'laura.lefevre@cereallovers.lu' }, t.d.now);
  assert.match((await hit(t, '/equipe', { cookie: laura2 })).text, /Salut ! C’est qui/);
});

await ok('generator: a double tap on "Créer" makes one voucher, not two (and one waiting order, not two)', async () => {
  const t = wire(rig());
  const ck = await enter(t);
  const once = (await hit(t, '/equipe/bons', { cookie: ck })).text.match(/name="once" value="([A-Za-z0-9]+)"/)[1];
  const a = await hit(t, '/equipe', { method: 'POST', cookie: ck, form: { op: 'create', ...FORM, seen: '1', once } });
  const b = await hit(t, '/equipe', { method: 'POST', cookie: ck, form: { op: 'create', ...FORM, seen: '1', once } });
  assert.equal(a.location, b.location);
  assert.equal((await D.register(t.d, { f: 'valid' })).length, 1);
  const once2 = (await hit(t, '/equipe/bons', { cookie: ck })).text.match(/name="once" value="([A-Za-z0-9]+)"/)[1];
  assert.notEqual(once2, once);
  await hit(t, '/equipe', { method: 'POST', cookie: ck, form: { op: 'create', ...FORM, once: once2 } });
  await hit(t, '/equipe', { method: 'POST', cookie: ck, form: { op: 'create', ...FORM, once: once2 } });
  assert.equal((await D.register(t.d, { f: 'waiting' })).length, 1);
});

await ok('booking: a mistyped voucher code on the day page is refused, not booked without the voucher', async () => {
  const t = wire(rig());
  const ck = await enter(t);
  const r = await hit(t, '/equipe', { method: 'POST', cookie: ck, form: { op: 'book', back: 'day', date: '2027-01-09', name: 'Marie', code: 'CL-12' } });
  assert.match(r.location, /bad=voucher/);
  assert.equal((await D.bookingsOn(t.d, '2027-01-09')).list.length, 0);
});

await ok('roster: the last admin cannot take away their own admin rights', async () => {
  const t = rig({ VOUCHER_TEAM: 'ivana.thill@cereallovers.lu', VOUCHER_ADMINS: 'ivana.thill@cereallovers.lu' });
  await T.roster(t.store, t.cfg);
  const r = await T.addMember(t.store, t.cfg, { name: 'Ivana', email: 'ivana.thill@cereallovers.lu', admin: false });
  assert.equal(r.ok, false);
  assert.equal(r.why, 'last-admin');
  assert.equal((await T.roster(t.store, t.cfg)).find((m) => m.name === 'Ivana').admin, true);
});

await ok('scan: the team sees the state, what it is and ONE big button; the rest is folded under "Plus d’options"', async () => {
  const t = wire(rig());
  const ck = await enter(t);
  const make = async (extra = {}) => (await hit(t, '/equipe', { method: 'POST', cookie: ck, form: { op: 'create', ...FORM, seen: '1', ...extra } })).location.split('/')[2].split('?')[0];
  const sum = (html) => flat((html.match(/<p class="scan-sum">([\s\S]*?)<\/p>/) || [])[1] || '');
  const code = await make();
  const scan = (await hit(t, '/bon/' + code, { cookie: ck })).text;
  assert.match(sum(scan), /pour Marie/); assert.match(sum(scan), /de Tom/);
  const iUse = scan.indexOf('Utiliser ce bon'), iMore = scan.indexOf('<details class="more"');
  assert.ok(iUse > 0, 'one big button'); assert.ok(iMore > iUse, 'the options come after the button');
  assert.ok(scan.indexOf('Envoyer le bon par e-mail') > iMore, 'sending is folded'); assert.ok(scan.indexOf('Réserver un samedi') > iMore, 'booking is folded');
  assert.match(scan, /<details class="more"><summary>Plus d’options<\/summary>/, 'closed after a plain scan');
  assert.match((await hit(t, '/bon/' + code + '?ok=new', { cookie: ck })).text, /<details class="more" open>/, 'open right after creating it');
  const amount = await make({ offer: 'montant', amount: '50' });
  const a = (await hit(t, '/bon/' + amount, { cookie: ck })).text;
  assert.match(a, /Utiliser ce bon/); assert.match(sum(a), /50/); assert.doesNotMatch(a, /Réserver un samedi/);
  await hit(t, '/equipe', { method: 'POST', cookie: ck, form: { op: 'book', code, date: '2027-01-09', name: 'Marie', people: '1' } });
  assert.match(sum((await hit(t, '/bon/' + code, { cookie: ck })).text), /Réservé : samedi 9 janvier 2027/);
  await hit(t, '/equipe', { method: 'POST', cookie: ck, form: { op: 'use', code } });
  const used = (await hit(t, '/bon/' + code, { cookie: ck })).text;
  assert.match(used, /déjà utilisé/); assert.doesNotMatch(used, /name="op" value="use"/, 'no button on a used voucher');
  const late = await make();
  t.d.now = Date.parse('2027-05-01T10:00:00Z');                        // after its end date (the old phone login has run out too)
  assert.match((await hit(t, '/bon/' + late, { cookie: await enter(t) })).text, /Utiliser quand même/);
});

await ok('scan → "connexion équipe" → log in → back on the voucher that was scanned', async () => {
  const t = wire(rig());
  const r = await hit(t, '/bon/equipe?next=CL-2222-3333');
  assert.equal(r.location, '/equipe?next=%2Fbon%2FCL-2222-3333');
  const door = await hit(t, '/equipe?next=%2Fbon%2FCL-2222-3333');
  assert.match(door.text, /name="next" value="\/bon\/CL-2222-3333"/);
});

console.log(`\n${passed} passed`);
if (failed) { console.log(`${failed} FAILED`); process.exit(1); }
