// Local test of "book your Saturday with your gift voucher" (/reserver): storage in memory, mail captured, a fake clock.
// Run: node tools/vouchers/booking-test.mjs   (made-up codes only, never real ones)
import assert from 'node:assert/strict';
import { memoryStore } from '../../cereallovers-preview/api/_lib/store.js';
import * as V from '../../cereallovers-preview/api/_lib/vouchers.js';

const SITE = 'https://www.cereallovers.lu';
const T0 = Date.parse('2026-12-13T10:00:00Z');
const flat = (s) => String(s).replace(/ /g, ' ');
let passed = 0;
const ok = async (name, fn) => { await fn(); passed++; console.log('  ✓', name); };

const WHERE = { en: 'Our atelier · 1–5 rue de Neuerburg, Beggen', fr: 'Notre atelier · 1–5 rue de Neuerburg, Beggen' };
const COURSES = {
  signup: { to: 'laura.lefevre@cereallovers.lu', cc: 'hello@cereallovers.lu' },
  sessions: [
    { course: 'hobby', start: '2026-11-14', time: '09:30–12:30', where: WHERE },
    { course: 'hobby', start: '2026-12-19', time: '09:30–12:30', where: WHERE },
    { course: 'hobby', start: '2027-01-09', time: '09:30–12:30', where: WHERE },
    { course: 'pro', start: '2027-01-18', end: '2027-01-19', time: '09:00–12:00', where: 'Chambre de Commerce' },
    { course: 'hobby', start: '2027-02-13', time: '09:30–12:30', where: WHERE },
    { course: 'hobby', start: '2027-03-06', time: '09:30–12:30', where: WHERE, closed: true },
    { course: 'hobby', start: '2027-03-20', time: '09:30–12:30', where: WHERE },
    { course: 'hobby', start: '2027-04-17', time: '09:30–12:30', where: WHERE },
  ],
};

function rig(env = {}) {
  const store = memoryStore(), sent = [];
  const cfg = V.settings({ VERCEL_ENV: 'production', LEAD_SECRET: 'test-secret', CRON_SECRET: 'cron-test', ...env });
  const d = { store, send: async (m) => { sent.push(m); return { id: 'x' }; }, cfg, now: T0, courses: COURSES };
  return { store, sent, cfg, d };
}
async function call(d, path, { method = 'GET', form, cookie, origin = SITE, ip = '1.2.3.4' } = {}) {
  const headers = { 'x-real-ip': ip };
  if (cookie) headers.cookie = cookie;
  let body;
  if (form) { headers['content-type'] = 'application/x-www-form-urlencoded'; body = new URLSearchParams(form).toString(); if (origin) headers.origin = origin; }
  const r = await V.handle(new Request(SITE + path, { method, headers, body }), d);
  const text = r.status === 303 ? '' : flat(await r.text());
  return { status: r.status, text, location: r.headers.get('location') };
}
async function login(t, email = 'laura.lefevre@cereallovers.lu') {
  const before = t.sent.length;
  await call(t.d, '/api/bon?page=equipe', { method: 'POST', form: { op: 'login', email } });
  const code = t.sent.slice(before).pop().subject.replace(/\D/g, '');
  const r = await V.handle(new Request(SITE + '/api/bon?page=equipe', { method: 'POST', headers: { origin: SITE, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ op: 'code', email, code6: code }).toString() }), t.d);
  return r.headers.get('set-cookie').split(';')[0];
}
// a paid Hobby voucher, valid until 31 March 2027 (like Georgiana's)
async function paid(t, code = 'CL-F4KE-2A3B', until = '2027-03-31') {
  await V.importCodes({ store: t.store, now: T0, codes: [code], value: '1 cours barista Hobby · 175 €' });
  await V.activate({ store: t.store, now: T0, code, from: 'Georgiana Buturoiu', until, by: 'Ivana' });
  return code;
}
const FORM = { op: 'reserve', code: 'CL-F4KE-2A3B', date: '2027-01-09', name: 'Marie Dupont', email: 'marie@example.com', phone: '', gift: 'Georgiana' };
const page = (q = '') => '/api/bon?page=reserver' + q;

console.log('book a Saturday with a gift voucher');

await ok('the page asks for the code; /reserver is the address', async () => {
  const t = rig();
  const r = await call(t.d, '/reserver');
  assert.equal(r.status, 200);
  assert.match(r.text, /Book your course/);
  assert.match(r.text, /name="code"/);
});

await ok('with a valid code: the Hobby Saturdays still to come, up to the voucher’s end date, nothing else', async () => {
  const t = rig();
  await paid(t);
  const r = await call(t.d, page('&code=cl f4ke 2a3b'));
  for (const d of ['2026-12-19', '2027-01-09', '2027-02-13', '2027-03-20']) assert.match(r.text, new RegExp(`value="${d}"`), d);
  for (const d of ['2026-11-14', '2027-01-18', '2027-03-06', '2027-04-17']) assert.doesNotMatch(r.text, new RegExp(`value="${d}"`), d);
  assert.match(r.text, /Saturday 9 January 2027/);
  assert.match(r.text, /31 March 2027/);
  assert.match(r.text, /name="name"/);
  assert.match(r.text, /name="email"/);
});

await ok('a date from the dates list comes pre-chosen', async () => {
  const t = rig();
  await paid(t);
  const r = await call(t.d, page('&code=CL-F4KE-2A3B&date=2027-02-13'));
  assert.match(r.text, /value="2027-02-13" checked/);
});

await ok('booking: saved on the voucher and on that Saturday’s list; the voucher stays valid until the day', async () => {
  const t = rig();
  await paid(t);
  const r = await call(t.d, page(), { method: 'POST', form: FORM });
  assert.equal(r.status, 200);
  assert.match(r.text, /You’re booked/);
  assert.match(r.text, /Saturday 9 January 2027/);
  assert.match(r.text, /09:30–12:30/);
  assert.match(r.text, /rue de Neuerburg/);
  const v = await V.getVoucher(t.store, 'CL-F4KE-2A3B');
  assert.equal(v.bookedFor, '2027-01-09');
  assert.equal(V.state(v, T0), 'valid');
  const ids = await t.store.zrange('bk:2027-01-09');
  assert.equal(ids.length, 1);
  const b = await t.store.hgetall('b:' + ids[0]);
  assert.equal(v.bookingId, ids[0]);
  assert.equal(b.name, 'Marie Dupont');
  assert.equal(b.email, 'marie@example.com');
  assert.equal(b.code, 'CL-F4KE-2A3B');
  assert.equal(b.status, 'ok');
  assert.equal(b.people, '1');
  assert.equal(b.by, 'site');
});

await ok('booking: Laura gets an email (hello@ in copy), the person gets a confirmation', async () => {
  const t = rig();
  await paid(t);
  await call(t.d, page(), { method: 'POST', form: FORM });
  assert.equal(t.sent.length, 2);
  const team = t.sent.find((m) => String(m.to).includes('laura.lefevre@cereallovers.lu'));
  assert.ok(team, 'mail to Laura');
  assert.match(String(team.cc), /hello@cereallovers\.lu/);
  assert.match(team.subject, /9 janvier/);
  assert.match(team.subject, /Marie Dupont/);
  for (const s of ['Marie Dupont', 'marie@example.com', 'CL-F4KE-2A3B', 'Georgiana Buturoiu', 'Georgiana', '1 / 8']) assert.ok(team.text.includes(s), s);
  const guest = t.sent.find((m) => String(m.to).includes('marie@example.com'));
  assert.ok(guest, 'confirmation');
  assert.match(String(guest.replyTo), /laura\.lefevre@cereallovers\.lu/);
  assert.match(guest.subject, /9 January/);
  for (const s of ['Saturday 9 January 2027', '09:30–12:30', 'rue de Neuerburg']) assert.ok(guest.text.includes(s), s);
  assert.ok(!guest.text.includes('CL-F4KE-2A3B'), 'the code is not repeated in the confirmation');
});

await ok('one voucher, one booking: a second try shows the date already booked, nothing changes', async () => {
  const t = rig();
  await paid(t);
  await call(t.d, page(), { method: 'POST', form: FORM });
  const again = await call(t.d, page(), { method: 'POST', form: { ...FORM, date: '2027-02-13', name: 'Someone else' } });
  assert.match(again.text, /already booked/);
  assert.match(again.text, /Saturday 9 January 2027/);
  assert.equal((await t.store.zrange('bk:2027-02-13')).length, 0);
  assert.equal(t.sent.length, 2);
  const look = await call(t.d, page('&code=CL-F4KE-2A3B'));
  assert.match(look.text, /already booked/);
  assert.doesNotMatch(look.text, /name="date"/);
});

await ok('refused: a date after the voucher ends, a Pro date, a past date, a closed date', async () => {
  const t = rig();
  await paid(t);
  for (const date of ['2027-04-17', '2027-01-18', '2026-11-14', '2027-03-06', 'x']) {
    const r = await call(t.d, page(), { method: 'POST', form: { ...FORM, date } });
    assert.match(r.text, /Choose one of the Saturdays/, date);
  }
  assert.equal((await V.getVoucher(t.store, 'CL-F4KE-2A3B')).bookedFor || '', '');
  assert.equal(t.sent.length, 0);
});

await ok('refused: no name, or an email that is not one', async () => {
  const t = rig();
  await paid(t);
  const a = await call(t.d, page(), { method: 'POST', form: { ...FORM, name: ' ' } });
  assert.match(a.text, /Write your name/);
  const b = await call(t.d, page(), { method: 'POST', form: { ...FORM, email: 'marie' } });
  assert.match(b.text, /email doesn’t look right/);
  assert.equal(t.sent.length, 0);
});

await ok('vouchers that cannot book: unknown, not activated yet, used, blocked, expired', async () => {
  const t = rig();
  const u = await call(t.d, page('&code=CL-F4KE-9Z9Z'));
  assert.match(u.text, /can’t find this code/);
  await V.importCodes({ store: t.store, now: T0, codes: ['CL-F4KE-4C5D'], value: '1 cours barista Hobby · 175 €' });
  assert.match((await call(t.d, page('&code=CL-F4KE-4C5D'))).text, /not active yet/);
  await paid(t, 'CL-F4KE-6E7F');
  await V.useVoucher({ store: t.store, now: T0, code: 'CL-F4KE-6E7F', by: 'Laura' });
  assert.match((await call(t.d, page('&code=CL-F4KE-6E7F'))).text, /already been used/);
  await paid(t, 'CL-F4KE-7G8H');
  await V.block({ store: t.store, now: T0, code: 'CL-F4KE-7G8H', by: 'Ivana' });
  assert.match((await call(t.d, page('&code=CL-F4KE-7G8H'))).text, /been blocked/);
  await paid(t, 'CL-F4KE-8H9J', '2026-12-31');
  t.d.now = Date.parse('2027-01-05T10:00:00Z');
  assert.match((await call(t.d, page('&code=CL-F4KE-8H9J'))).text, /has expired/);
  const post = await call(t.d, page(), { method: 'POST', form: { ...FORM, code: 'CL-F4KE-4C5D' } });
  assert.match(post.text, /not active yet/);
  assert.equal(t.sent.length, 0);
});

await ok('a full Saturday: shown as full and refused (8 places)', async () => {
  const t = rig();
  for (let i = 0; i < 8; i++) {
    const c = `CL-F4KE-${'23456789'[i]}AAA`;
    await paid(t, c);
    const r = await call(t.d, page(), { method: 'POST', form: { ...FORM, code: c, email: `p${i}@example.com` } });
    assert.match(r.text, /You’re booked/, 'booking ' + i);
  }
  await paid(t, 'CL-F4KE-BBBB');
  const look = await call(t.d, page('&code=CL-F4KE-BBBB'));
  assert.match(look.text, /value="2027-01-09" disabled/);
  assert.match(look.text, /· full/);
  const r = await call(t.d, page(), { method: 'POST', form: { ...FORM, code: 'CL-F4KE-BBBB' } });
  assert.match(r.text, /This Saturday is full/);
  assert.equal((await V.getVoucher(t.store, 'CL-F4KE-BBBB')).bookedFor || '', '');
});

await ok('a test copy (preview) sends every booking email to ivana.thill@ only', async () => {
  const t = rig({ VERCEL_ENV: 'preview' });
  await paid(t);
  await call(t.d, page(), { method: 'POST', form: FORM });
  assert.equal(t.sent.length, 2);
  for (const m of t.sent) { assert.equal(String(m.to), 'ivana.thill@cereallovers.lu'); assert.ok(!m.cc); assert.match(m.subject, /^\[test\]/); }
});

await ok('a booking must come from our own site', async () => {
  const t = rig();
  await paid(t);
  const r = await call(t.d, page(), { method: 'POST', form: FORM, origin: 'https://evil.example' });
  assert.equal(r.status, 403);
  assert.equal(t.sent.length, 0);
});

await ok('our pages let the browser say they are ours: no "no-referrer" (it makes every form arrive as origin "null" and be refused)', async () => {
  const t = rig();
  for (const path of ['/reserver', '/bon', '/bon/equipe']) {
    const r = await V.handle(new Request(SITE + path), t.d);
    assert.equal(r.headers.get('referrer-policy'), 'same-origin', path);
  }
  await paid(t);
  const r = await call(t.d, page(), { method: 'POST', form: FORM, origin: 'null' });
  assert.equal(r.status, 403, 'a form with origin "null" is still refused');
});

await ok('too many tries from one place are slowed down', async () => {
  const t = rig();
  let last;
  for (let i = 0; i < 31; i++) last = await call(t.d, page(), { method: 'POST', form: { ...FORM, code: 'CL-F4KE-9Z9Z' } });
  assert.equal(last.status, 429);
});

await ok('the voucher page: a "book your Saturday" button; once booked, the date', async () => {
  const t = rig();
  await paid(t);
  const before = await call(t.d, '/bon/CL-F4KE-2A3B');
  assert.match(before.text, /href="\/reserver\?code=CL-F4KE-2A3B"/);
  await call(t.d, page(), { method: 'POST', form: FORM });
  const after = await call(t.d, '/bon/CL-F4KE-2A3B');
  assert.match(after.text, /Booked for/);
  assert.match(after.text, /Saturday 9 January 2027/);
  assert.doesNotMatch(after.text, /href="\/reserver\?code=/);
});

await ok('the team sees it: on the voucher (with the name) and in the list of Saturdays', async () => {
  const t = rig();
  await paid(t);
  await call(t.d, page(), { method: 'POST', form: FORM });
  const laura = await login(t);
  const v = await call(t.d, '/bon/CL-F4KE-2A3B', { cookie: laura });
  assert.match(v.text, /samedi 9 janvier 2027/);
  assert.match(v.text, /Marie Dupont/);
  const list = await call(t.d, '/bon/equipe', { cookie: laura });
  assert.match(list.text, /Les samedis/);
  assert.match(list.text, /9 janv/);
  assert.match(list.text, /Marie Dupont/);
  assert.match(list.text, /1 \/ 8/);
});

// Ivana, 17 Dec 2026: "write on our booking page, quite large, that the courses are held in the atelier"
// (Beggen, 1–5 rue de Neuerburg, L-2215 Luxembourg), not at the café on Place du Théâtre.
const atelierBox = (s) => /class="atelier"/.test(s) && /Our atelier in Beggen/.test(s) && /1–5 rue de Neuerburg/.test(s) && /L-2215 Luxembourg/.test(s);

await ok('the atelier address shows large on every booking step: code, choose, done', async () => {
  const t = rig();
  await paid(t);
  assert.ok(atelierBox((await call(t.d, '/reserver')).text), 'code step');
  assert.ok(atelierBox((await call(t.d, page('&code=CL-F4KE-2A3B'))).text), 'choose step');
  const done = await call(t.d, page(), { method: 'POST', form: FORM });
  const shown = done.location ? (await call(t.d, done.location)).text : done.text;
  assert.ok(atelierBox(shown), 'done page');
});

await ok('the confirmation email gives the full atelier address and says it is not the café', async () => {
  const t = rig();
  await paid(t);
  await call(t.d, page(), { method: 'POST', form: FORM });
  const guest = t.sent.find((m) => String(m.to).includes('marie@example.com'));
  for (const s of ['Our atelier in Beggen', '1–5 rue de Neuerburg', 'L-2215 Luxembourg', 'not at the café']) assert.ok(guest.text.includes(s), s);
});

await ok('the voucher page of a course voucher says where the course is', async () => {
  const t = rig();
  await paid(t);
  assert.ok(atelierBox((await call(t.d, '/bon/CL-F4KE-2A3B')).text));
});

// Ivana, 17 Dec 2026, testing as a client: "I type the code and it's not findable". People skip the "CL",
// and a client who reads English gets only French. Made-up codes only.
await ok('a code typed without "CL" (or in small letters, with spaces) still finds the voucher and shows the Saturdays', async () => {
  const t = rig(); await paid(t);
  for (const typed of ['F4KE-2A3B', 'f4ke 2a3b', 'F4KE2A3B']) {
    const r = await call(t.d, page('&code=' + encodeURIComponent(typed)));
    assert.equal(r.status, 200, typed);
    assert.match(r.text, /name="date" value="2027-01-09"/, typed);
  }
});
await ok('a code we cannot find gets a clear message saying what to check', async () => {
  const t = rig(); await paid(t);
  const r = await call(t.d, page('&code=CL-ZZZZ-ZZZZ'));
  assert.equal(r.status, 404);
  for (const s of ['We can’t find this code', 'never 0, O, 1, I or L']) assert.ok(r.text.includes(s), s);
  const bad = await call(t.d, page('&code=hello'));
  for (const s of ['This doesn’t look like a voucher code']) assert.ok(bad.text.includes(s), s);
});
await ok('the voucher check (/bon) finds a code typed without "CL" too, and says clearly when a code is unknown', async () => {
  const t = rig(); await paid(t);
  const r = await call(t.d, '/api/bon?page=home&code=' + encodeURIComponent('f4ke-2a3b'));
  assert.equal(r.status, 303); assert.equal(r.location, '/bon/CL-F4KE-2A3B');
  const v = await call(t.d, '/api/bon?code=F4KE-2A3B');
  assert.equal(v.status, 200); assert.match(v.text, /This voucher is valid/);
  const u = await call(t.d, '/api/bon?code=CL-ZZZZ-ZZZZ');
  assert.equal(u.status, 404);
  for (const s of ['We can’t find this code', 'never 0, O, 1, I or L']) assert.ok(u.text.includes(s), s);
});

// Ivana, 22 Dec 2026: "completely switch off the French site ... it's not a good translation". Everything a visitor sees
// is English. The team space (/equipe, and /bon once logged in) and the email to Laura stay French: the team works in French.
const FRENCH = /\b(votre|vos|nous|vous|bon|bons|cours|samedi|samedis|janvier|février|mars|réserver|réservé|valable|jusqu’au|offre|code imprimé|utilisé|bloqué|expiré|connexion|équipe|essais|vérifier|continuer|horaire|bonjour|places libres|complet|souci|comptoir)\b/i;
// the one French thing on a visitor's page is the team's own way in, marked lang="fr"
const visible = (html) => html.replace(/<a lang="fr"[^>]*>Espace équipe<\/a>/g, ' ').replace(/<(style|script)[\s\S]*?<\/\1>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const english = (html, what) => { assert.match(html, /<html lang="en">/, what); const m = visible(html).match(FRENCH); assert.ok(!m, `${what}: "${m && m[0]}"`); };
await ok('English only: every page and email a visitor can get', async () => {
  const t = rig(); await paid(t);
  english((await call(t.d, '/reserver')).text, 'code step');
  english((await call(t.d, page('&code=hello'))).text, 'bad code');
  english((await call(t.d, page('&code=CL-ZZZZ-ZZZZ'))).text, 'unknown code');
  english((await call(t.d, page('&code=CL-F4KE-2A3B'))).text, 'choose a Saturday');
  for (const bad of [{ date: 'x' }, { name: ' ' }, { email: 'marie' }]) english((await call(t.d, page(), { method: 'POST', form: { ...FORM, ...bad } })).text, JSON.stringify(bad));
  english((await call(t.d, '/bon/CL-F4KE-2A3B')).text, 'voucher page, valid');
  english((await call(t.d, page(), { method: 'POST', form: FORM })).text, 'booked');
  english((await call(t.d, page('&code=CL-F4KE-2A3B'))).text, 'already booked');
  english((await call(t.d, '/bon/CL-F4KE-2A3B')).text, 'voucher page, booked');
  const guest = t.sent.find((m) => String(m.to).includes('marie@example.com'));
  english(guest.html, 'confirmation email');
  for (const s of [guest.subject, guest.text]) assert.ok(!FRENCH.test(s), s.match(FRENCH));
  for (const q of ['/bon', '/bon?bad=1', '/bon/CL-ZZZZ-ZZZZ']) english((await call(t.d, q)).text, q);
  await V.importCodes({ store: t.store, now: T0, codes: ['CL-F4KE-4C5D'], value: '1 cours barista Hobby · 175 €' });
  english((await call(t.d, page('&code=CL-F4KE-4C5D'))).text, 'not active yet');
  await V.importCodes({ store: t.store, now: T0, codes: ['CL-F4KE-5D6E'], value: '50 €', kind: 'amount' });
  await V.activate({ store: t.store, now: T0, code: 'CL-F4KE-5D6E', from: 'G', until: '2027-03-31', by: 'Ivana' });
  english((await call(t.d, '/bon/CL-F4KE-5D6E')).text, 'amount voucher');
  english((await call(t.d, page('&code=CL-F4KE-5D6E'))).text, 'amount voucher, booking');
  await V.useVoucher({ store: t.store, now: T0, code: 'CL-F4KE-2A3B', by: 'Laura' });
  english((await call(t.d, '/bon/CL-F4KE-2A3B')).text, 'used'); english((await call(t.d, page('&code=CL-F4KE-2A3B'))).text, 'used, booking');
  await paid(t, 'CL-F4KE-7G8H'); await V.block({ store: t.store, now: T0, code: 'CL-F4KE-7G8H', by: 'Ivana' });
  english((await call(t.d, '/bon/CL-F4KE-7G8H')).text, 'blocked'); english((await call(t.d, page('&code=CL-F4KE-7G8H'))).text, 'blocked, booking');
  await paid(t, 'CL-F4KE-8H9J', '2026-12-31'); t.d.now = Date.parse('2027-01-05T10:00:00Z');
  english((await call(t.d, '/bon/CL-F4KE-8H9J')).text, 'expired'); english((await call(t.d, page('&code=CL-F4KE-8H9J'))).text, 'expired, booking');
  english((await call(t.d, page(), { method: 'POST', form: FORM, origin: 'https://evil.example' })).text, 'refused');
  let slow; for (let i = 0; i < 31; i++) slow = await call(t.d, page(), { method: 'POST', form: { ...FORM, code: 'CL-F4KE-9Z9Z' } });
  assert.equal(slow.status, 429); english(slow.text, 'too many tries');
});
await ok('what the voucher offers reads in English for the client, however the team saved it', async () => {
  for (const [saved, shown] of [['1 cours barista Hobby · 175 €', '1 Hobby barista course · 175 €'], ['1 cours Hobby · latte art', '1 Hobby course · latte art'], ['1 cours Hobby', '1 Hobby course'], ['1 Hobby course · espresso', '1 Hobby course · espresso'], ['50 €', '50 €']]) assert.equal(V.valueEn(saved), shown);
});
await ok('the team keeps French: the email to Laura and the voucher page once logged in', async () => {
  const t = rig(); await paid(t);
  await call(t.d, page(), { method: 'POST', form: FORM });
  const team = t.sent.find((m) => String(m.to).includes('laura.lefevre@cereallovers.lu'));
  assert.match(team.text, /Nouvelle réservation/); assert.match(team.html, /<html lang="fr">/);
  assert.match((await call(t.d, '/bon/CL-F4KE-2A3B', { cookie: await login(t) })).text, /Ce qu’il offre/);
});
await ok('the way in for the team says "Espace équipe", in French, on every voucher page (Ivana, 22 Dec 2026)', async () => {
  const t = rig(); await paid(t);
  for (const p of ['/bon', '/bon/CL-F4KE-2A3B', '/bon/CL-ZZZZ-ZZZZ']) {
    const html = (await call(t.d, p)).text;
    assert.match(html, /<a lang="fr" href="\/bon\/equipe[^"]*">Espace équipe<\/a>/, p); assert.doesNotMatch(html, /Team login|Part of the team/, p);
  }
});
await ok('if something breaks, the team reads it in French and a visitor in English', async () => {
  const at = (u, cookie) => V.hiccup(new Request('https://www.cereallovers.lu' + u, { headers: cookie ? { cookie } : {} }));
  assert.match(at('/api/bon?page=equipe'), /Petit souci technique/); assert.match(at('/api/bon?code=CL-ZZZZ-ZZZZ', 'cl_team=x'), /Petit souci technique/);
  assert.match(at('/api/bon?code=CL-ZZZZ-ZZZZ'), /Small technical hiccup/);
});

console.log(`\n${passed} passed`);
