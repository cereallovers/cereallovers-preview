// Local test of the team desk (/equipe): who is on the team, logging in by first name,
// the voucher generator, bookings and the 2027 calendar. Storage in memory, mail captured, fake clock.
// Run: node tools/vouchers/desk-test.mjs
import assert from 'node:assert/strict';
import { memoryStore } from '../../cereallovers-preview/api/_lib/store.js';
import * as V from '../../cereallovers-preview/api/_lib/vouchers.js';
import * as T from '../../cereallovers-preview/api/_lib/team.js';
import * as D from '../../cereallovers-preview/api/_lib/desk.js';

const T0 = Date.parse('2026-12-12T10:00:00Z');
let passed = 0;
const ok = async (name, fn) => { await fn(); passed++; console.log('  ✓', name); };
const flat = (s) => String(s).replace(/ /g, ' ');

export function rig(env = {}) {
  const store = memoryStore(), sent = [];
  const cfg = V.settings({ VERCEL_ENV: 'production', LEAD_SECRET: 'test-secret', CRON_SECRET: 'cron-test',
    VOUCHER_TEAM: 'ivana.thill@cereallovers.lu,laura.lefevre@cereallovers.lu,jordan.pompey@cereallovers.lu,hello@cereallovers.lu', ...env });
  const d = { store, send: async (m) => { sent.push(m); return { id: 'x' }; }, cfg, now: T0 };
  return { store, sent, cfg, d };
}

console.log('team desk: the team');

await ok('names: first name found whatever the case, spaces or accents; near misses are not', async () => {
  const t = rig();
  const list = await T.roster(t.store, t.cfg);
  for (const typed of ['laura', ' LAURA ', 'Laurà', 'Laura Lefevre']) assert.equal(T.findByName(list, typed)?.email, 'laura.lefevre@cereallovers.lu', typed);
  for (const typed of ['lauraa', 'bob', '', 'l']) assert.equal(T.findByName(list, typed), null, typed);
  assert.equal(T.findByName(list, 'hello')?.email, 'hello@cereallovers.lu');
});

await ok('roster: seeded once from the settings, with names, admins and a colour each; then kept in storage', async () => {
  const t = rig();
  const list = await T.roster(t.store, t.cfg);
  assert.deepEqual(list.map((m) => m.name), ['Ivana', 'Laura', 'Jordan', 'hello@']);
  assert.deepEqual(list.filter((m) => m.admin).map((m) => m.name), ['Ivana', 'hello@']);
  assert.ok(list.every((m) => /^#[0-9a-f]{6}$/i.test(m.color)));
  await T.addMember(t.store, t.cfg, { name: 'Josy', email: 'Josy@CerealLovers.lu ' });
  await T.removeMember(t.store, t.cfg, 'jordan.pompey@cereallovers.lu');
  const after = await T.roster(t.store, t.cfg);
  assert.deepEqual(after.map((m) => m.name), ['Ivana', 'Laura', 'hello@', 'Josy']);
  assert.equal(after.find((m) => m.name === 'Josy').email, 'josy@cereallovers.lu');
});

await ok('roster: a preview starts with the whole team (Josy too) so Ivana can try every name', async () => {
  const cfg = V.settings({ VERCEL_ENV: 'preview', LEAD_SECRET: 's' });
  const list = await T.roster(memoryStore(), cfg);
  assert.deepEqual(list.map((m) => m.name), ['Ivana', 'Laura', 'Jordan', 'Josy', 'hello@']);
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
const FORM = { offer: 'hobby', theme: 'latte', from: 'Tom', to: 'Marie', message: 'pour ton premier cœur', lang: 'fr', pay: 'wero', paidOn: '2026-12-12', payName: 'Tom Muller', email: 'tom@example.com' };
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

await ok('generator: valid until = one year after the payment date, end of that day', async () => {
  const t = rig();
  const r = await D.createOrder(t.d, { ...FORM, paidOn: '2026-12-10', seen: '1' }, ME);
  assert.equal(Number(r.voucher.validUntil), Date.parse('2027-12-10T23:59:59+01:00'));
  t.d.now = Date.parse('2028-03-01T10:00:00Z');
  const leap = await D.createOrder(t.d, { ...FORM, paidOn: '2028-02-29', seen: '1' }, ME);
  assert.equal(Number(leap.voucher.validUntil), Date.parse('2029-02-28T23:59:59+01:00'));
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

console.log(`\n${passed} passed`);
