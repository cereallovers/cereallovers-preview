// Local test of the gift-voucher check (/bon): storage in memory, mail captured, a fake clock.
// Run: node tools/vouchers/test.mjs
import assert from 'node:assert/strict';
import { memoryStore } from '../../cereallovers-preview/api/_lib/store.js';
import * as V from '../../cereallovers-preview/api/_lib/vouchers.js';
import { guardMail } from '../../cereallovers-preview/api/_lib/team.js';

const SITE = 'https://www.cereallovers.lu';
const T0 = Date.parse('2026-12-12T10:00:00Z');
const flat = (s) => String(s).replace(/ /g, ' ');
let passed = 0;
const ok = async (name, fn) => { await fn(); passed++; console.log('  ✓', name); };

function rig(env = {}) {
  const store = memoryStore(), sent = [];
  const cfg = V.settings({ VERCEL_ENV: 'production', LEAD_SECRET: 'test-secret', CRON_SECRET: 'cron-test', ...env });
  const d = { store, send: async (m) => { sent.push(m); return { id: 'x' }; }, cfg, now: T0 };
  return { store, sent, cfg, d };
}
async function call(d, path, { method = 'GET', form, cookie, origin = SITE, auth, json, ip = '1.2.3.4' } = {}) {
  const headers = { 'x-real-ip': ip };
  if (cookie) headers.cookie = cookie;
  if (auth) headers.authorization = auth;
  let body;
  if (form) { headers['content-type'] = 'application/x-www-form-urlencoded'; body = new URLSearchParams(form).toString(); if (origin) headers.origin = origin; }
  if (json) { headers['content-type'] = 'application/json'; body = JSON.stringify(json); }
  const r = await V.handle(new Request(SITE + path, { method, headers, body }), d);
  const text = r.status === 303 ? '' : flat(await r.text());
  return { status: r.status, text, location: r.headers.get('location'), setCookie: r.headers.get('set-cookie') };
}
async function login(t, email = 'ivana.thill@cereallovers.lu') {
  const before = t.sent.length;
  await call(t.d, '/api/bon?page=equipe', { method: 'POST', form: { op: 'login', email } });
  const code = t.sent.slice(before).pop().subject.replace(/\D/g, '');
  const r = await call(t.d, '/api/bon?page=equipe', { method: 'POST', form: { op: 'code', email, code6: code } });
  return r.setCookie.split(';')[0];
}
const at = (d, ms) => { d.now = ms; return d; };

console.log('gift-voucher check');

await ok('codes: normalized from what people type, never with 0/O/1/I/L', async () => {
  assert.equal(V.normalize(' cl F4ke-2a3b '), 'CL-F4KE-2A3B');
  assert.equal(V.normalize('CLF4KE2A3B'), 'CL-F4KE-2A3B');
  assert.equal(V.normalize('CL-2KMA-2ZG0'), '');
  assert.equal(V.normalize('CL-IOL2-2ZGH'), '');
  assert.equal(V.normalize('hello'), '');
  const seen = new Set();
  for (let i = 0; i < 2000; i++) { const c = V.newCode(); assert.equal(V.normalize(c), c); seen.add(c); }
  assert.ok(seen.size > 1990);
});

await ok('settings: a preview starts with the whole team (its mail all goes to Ivana); production the four team addresses', async () => {
  const p = V.settings({ VERCEL_ENV: 'preview', LEAD_SECRET: 's' });
  assert.deepEqual(p.team, ['ivana.thill@cereallovers.lu', 'laura.lefevre@cereallovers.lu', 'jordan.pompey@cereallovers.lu', 'jocelyne.rasoanjanahary@cereallovers.lu', 'hello@cereallovers.lu']);
  const l = V.settings({ VERCEL_ENV: 'production', LEAD_SECRET: 's' });
  assert.ok(l.team.includes('laura.lefevre@cereallovers.lu') && l.team.includes('jordan.pompey@cereallovers.lu') && l.team.includes('hello@cereallovers.lu'));
  assert.ok(l.team.includes('jocelyne.rasoanjanahary@cereallovers.lu'));
  assert.deepEqual(l.admins, ['ivana.thill@cereallovers.lu', 'jocelyne.rasoanjanahary@cereallovers.lu', 'hello@cereallovers.lu']);
});

await ok('team login: code by email, wrong code refused, right code sets the phone cookie', async () => {
  const t = rig();
  const r0 = await call(t.d, '/api/bon?page=equipe');
  assert.match(r0.text, /Connexion équipe/);
  const r1 = await call(t.d, '/api/bon?page=equipe', { method: 'POST', form: { op: 'login', email: ' Laura.Lefevre@cereallovers.lu ' } });
  assert.match(r1.text, /un code à 6 chiffres vient de partir/);
  assert.equal(t.sent.length, 1);
  assert.deepEqual([t.sent[0].to, t.sent[0].from], ['laura.lefevre@cereallovers.lu', 'Cereal Lovers <bons@cereallovers.lu>']);
  assert.match(t.sent[0].subject, /^Ton code : \d{3} \d{3}$/);
  assert.match(flat(t.sent[0].html), /Salut Laura/);
  assert.match(t.sent[0].html, /href="https:\/\/www.cereallovers.lu\/bon\/equipe\?pour=laura.lefevre%40cereallovers.lu"/);
  assert.doesNotMatch(t.sent[0].html, /bypass/);
  const pv = rig({ VERCEL_ENV: 'preview', VERCEL_BRANCH_URL: 'x-git-vouchers.vercel.app', VERCEL_AUTOMATION_BYPASS_SECRET: 'bp' });
  await call(pv.d, '/api/bon?page=equipe', { method: 'POST', form: { op: 'login', email: 'ivana.thill@cereallovers.lu' } });
  assert.match(pv.sent[0].html, /https:\/\/x-git-vouchers.vercel.app\/bon\/equipe\?pour=ivana.thill%40cereallovers.lu&amp;x-vercel-protection-bypass=bp&amp;x-vercel-set-bypass-cookie=true/);
  assert.match((await call(t.d, '/api/bon?page=equipe&pour=laura.lefevre%40cereallovers.lu')).text, /Le code reçu/);
  const code = t.sent[0].subject.replace(/\D/g, '');
  const bad = await call(t.d, '/api/bon?page=equipe', { method: 'POST', form: { op: 'code', email: 'laura.lefevre@cereallovers.lu', code6: code === '000000' ? '111111' : '000000' } });
  assert.equal(bad.status, 403); assert.match(bad.text, /pas le bon code/);
  const good = await call(t.d, '/api/bon?page=equipe', { method: 'POST', form: { op: 'code', email: 'laura.lefevre@cereallovers.lu', code6: code.slice(0, 3) + ' ' + code.slice(3), next: 'CL-F4KE-2A3B' } });
  assert.equal(good.status, 303); assert.equal(good.location, '/bon/CL-F4KE-2A3B');
  assert.match(good.setCookie, /^cl_team=.+; Path=\/; Max-Age=34560000; HttpOnly; Secure; SameSite=Lax$/);
  const again = await call(t.d, '/api/bon?page=equipe', { method: 'POST', form: { op: 'code', email: 'laura.lefevre@cereallovers.lu', code6: code } });
  assert.equal(again.status, 403, 'a code works once');
  const page = await call(t.d, '/api/bon?page=equipe', { cookie: good.setCookie.split(';')[0] });
  assert.match(page.text, /Bonjour Laura/);
  assert.doesNotMatch(page.text, /Ajouter des codes/, 'Laura is not an admin');
});

await ok('team login: strangers get the same page and no email; 5 wrong tries end the code; 15 minutes max', async () => {
  const t = rig();
  const r = await call(t.d, '/api/bon?page=equipe', { method: 'POST', form: { op: 'login', email: 'someone@gmail.com' } });
  assert.match(r.text, /Si <b>someone@gmail.com<\/b> fait partie de l’équipe/);
  assert.equal(t.sent.length, 0);
  const p = rig({ VERCEL_ENV: 'preview' });
  p.d.send = guardMail(p.d.send, p.cfg);                      // as api/bon.js wires it
  await call(p.d, '/api/bon?page=equipe', { method: 'POST', form: { op: 'login', email: 'laura.lefevre@cereallovers.lu' } });
  assert.deepEqual(p.sent.map((m) => m.to), ['ivana.thill@cereallovers.lu'], 'never Laura from a preview: it lands at Ivana');
  await call(t.d, '/api/bon?page=equipe', { method: 'POST', form: { op: 'login', email: 'jordan.pompey@cereallovers.lu' } });
  const code = t.sent[0].subject.replace(/\D/g, '');
  for (let i = 0; i < 5; i++) await call(t.d, '/api/bon?page=equipe', { method: 'POST', form: { op: 'code', email: 'jordan.pompey@cereallovers.lu', code6: '999999' === code ? '888888' : '999999' } });
  const late = await call(t.d, '/api/bon?page=equipe', { method: 'POST', form: { op: 'code', email: 'jordan.pompey@cereallovers.lu', code6: code } });
  assert.equal(late.status, 403);
  const u = rig();
  await call(u.d, '/api/bon?page=equipe', { method: 'POST', form: { op: 'login', email: 'jordan.pompey@cereallovers.lu' } });
  const c2 = u.sent[0].subject.replace(/\D/g, '');
  at(u.d, T0 + 16 * 60000);
  const exp = await call(u.d, '/api/bon?page=equipe', { method: 'POST', form: { op: 'code', email: 'jordan.pompey@cereallovers.lu', code6: c2 } });
  assert.equal(exp.status, 403); assert.match(exp.text, /expiré/);
});

await ok('the phone cookie: forged or for someone taken off the list = not team', async () => {
  const t = rig();
  const ck = await login(t);
  const [name, val] = ck.split('=');
  const [e, exp, sig] = val.split('.');
  const forged = name + '=' + Buffer.from('laura.lefevre@cereallovers.lu').toString('base64url') + '.' + exp + '.' + sig;
  assert.equal(V.readSession(forged, t.cfg, T0), null);
  assert.equal(V.readSession(ck, t.cfg, T0).name, 'Ivana');
  assert.equal(V.readSession(ck, { ...t.cfg, team: ['laura.lefevre@cereallovers.lu'] }, T0), null);
  assert.equal(V.readSession(ck, t.cfg, T0 + 91 * 864e5), null, 'runs out after 90 days');
});

await ok('import (admin only), then a stranger scanning an unsold code learns nothing', async () => {
  const t = rig();
  const ivana = await login(t);
  const csv = 'nr,code,value,valid,sold on,client\n01,CL-F4KE-2A3B,1 cours barista Hobby 175 EUR,12 months,,Georgiana\n02,cl f4ke 4c5d,x\n03,CL-0000-0000,x\n04,CL-F4KE-2A3B';
  assert.deepEqual(V.extractCodes(csv), ['CL-F4KE-2A3B', 'cl f4ke 4c5d', 'CL-0000-0000', 'CL-F4KE-2A3B']);
  const r = await call(t.d, '/api/bon?page=equipe', { method: 'POST', cookie: ivana, form: { op: 'import', codes: csv, value: '1 cours barista Hobby · 175 €', batch: 'lot 1' } });
  assert.equal(r.location, '/bon/equipe?added=2&skipped=1&bad=1');
  const laura = await login(t, 'laura.lefevre@cereallovers.lu');
  const no = await call(t.d, '/api/bon?page=equipe', { method: 'POST', cookie: laura, form: { op: 'import', codes: 'CL-F4KE-6E7F' } });
  assert.equal(no.status, 403);
  const pub = await call(t.d, '/api/bon?code=CL-F4KE-2A3B');
  assert.match(pub.text, /Unknown code/);
  const team = await call(t.d, '/api/bon?code=CL-F4KE-2A3B', { cookie: laura });
  assert.match(team.text, /PAS ENCORE ACTIVÉ/); assert.match(team.text, /Paiement reçu : activer/);
});

await ok('activate once paid: valid until the printed date; the public page never shows who gave it', async () => {
  const t = rig();
  const ivana = await login(t);
  await V.importCodes({ store: t.store, now: T0, codes: ['CL-F4KE-2A3B'], value: '1 cours barista Hobby · 175 €' });
  const r = await call(t.d, '/bon/CL-F4KE-2A3B', { method: 'POST', cookie: ivana, form: { op: 'activate', code: 'CL-F4KE-2A3B', from: 'Georgiana <b>Buturoiu</b>', until: '2027-12-12' } });
  assert.equal(r.location, '/bon/CL-F4KE-2A3B?ok=activate');
  const team = await call(t.d, '/bon/CL-F4KE-2A3B?ok=activate', { cookie: ivana });
  assert.match(team.text, /VALABLE/); assert.match(team.text, /Georgiana &lt;b&gt;Buturoiu&lt;\/b&gt;/); assert.match(team.text, /12 décembre 2027/);
  assert.match(team.text, /demande qui l’a offert/);
  const pub = await call(t.d, '/bon/CL-F4KE-2A3B');
  assert.match(pub.text, /This voucher is valid/); assert.match(pub.text, /12 December 2027/);
  assert.doesNotMatch(pub.text, /Georgiana/);
  const twice = await V.activate({ store: t.store, now: T0, code: 'CL-F4KE-2A3B', from: 'X', until: '2027-12-12', by: 'Ivana' });
  assert.equal(twice.ok, false);
  await V.importCodes({ store: t.store, now: T0, codes: ['CL-F4KE-4C5D'], value: 'x' });
  const past = await call(t.d, '/bon/CL-F4KE-4C5D', { method: 'POST', cookie: ivana, form: { op: 'activate', code: 'CL-F4KE-4C5D', from: 'A', until: '2026-01-01' } });
  assert.equal(past.location, '/bon/CL-F4KE-4C5D?bad=date');
});

await ok('activate with no printed date: valid 3 months, to the end of that month (Ivana, 13 Dec 2026)', async () => {
  const t = rig();
  const ivana = await login(t);
  await V.importCodes({ store: t.store, now: T0, codes: ['CL-F4KE-6E7F'], value: '1 cours barista Hobby · 175 €' });
  const form = await call(t.d, '/bon/CL-F4KE-6E7F', { cookie: ivana });
  assert.match(form.text, /name="until" value="2027-03-31"/);
  const r = await V.activate({ store: t.store, now: T0, code: 'CL-F4KE-6E7F', from: 'A', by: 'Ivana' });
  assert.equal(r.ok, true);
  assert.equal(Number((await V.getVoucher(t.store, 'CL-F4KE-6E7F')).validUntil), Date.parse('2027-03-31T23:59:59+02:00'));
  assert.equal(V.validEnd('2026-12-13'), '2027-03-31', 'paid 13 Dec -> 31 March');
  assert.equal(V.validEnd('2026-11-30'), '2027-02-28');
  assert.equal(V.validEnd('2027-11-02'), '2028-02-29');
  assert.equal(V.validEnd('2027-01-01'), '2027-04-30');
});

await ok('an end date in summer time is that day, not the next one (31 March shows as 31 March)', async () => {
  const t = rig();
  const ivana = await login(t);
  assert.equal(V.endOfDay('2027-03-31'), Date.parse('2027-03-31T23:59:59+02:00'));
  assert.equal(V.endOfDay('2027-01-31'), Date.parse('2027-01-31T23:59:59+01:00'));
  assert.equal(V.ymd(V.endOfDay('2027-10-31')), '2027-10-31');
  await V.importCodes({ store: t.store, now: T0, codes: ['CL-F4KE-7G8H'], value: '1 cours barista Hobby · 175 €' });
  await V.activate({ store: t.store, now: T0, code: 'CL-F4KE-7G8H', from: 'A', until: '2027-03-31', by: 'Ivana' });
  const page = await call(t.d, '/bon/CL-F4KE-7G8H', { cookie: ivana });
  assert.match(page.text, /31 mars 2027/);
  assert.doesNotMatch(page.text, /1 avril 2027/);
});

await ok('use: asks "sure?", then once and for good; scanning again is red, for everyone', async () => {
  const t = rig();
  const laura = await login(t, 'laura.lefevre@cereallovers.lu');
  await V.importCodes({ store: t.store, now: T0, codes: ['CL-F4KE-2A3B'], value: '1 cours barista Hobby · 175 €' });
  await V.activate({ store: t.store, now: T0, code: 'CL-F4KE-2A3B', from: 'Georgiana', until: '2027-12-12', by: 'Ivana' });
  const ask = await call(t.d, '/bon/CL-F4KE-2A3B', { method: 'POST', cookie: laura, form: { op: 'use', code: 'CL-F4KE-2A3B' } });
  assert.match(ask.text, /Utiliser ce bon \?/); assert.match(ask.text, /Oui, utiliser maintenant/);
  assert.equal(V.state(await V.getVoucher(t.store, 'CL-F4KE-2A3B'), T0), 'valid', 'nothing happens before "yes"');
  at(t.d, T0 + 30 * 864e5);
  const yes = await call(t.d, '/bon/CL-F4KE-2A3B', { method: 'POST', cookie: laura, form: { op: 'use', code: 'CL-F4KE-2A3B', sure: '1' } });
  assert.equal(yes.location, '/bon/CL-F4KE-2A3B?ok=use');
  const done = await call(t.d, '/bon/CL-F4KE-2A3B?ok=use', { cookie: laura });
  assert.match(done.text, /C’est fait/); assert.match(done.text, /par Laura/);
  const again = await call(t.d, '/bon/CL-F4KE-2A3B', { method: 'POST', cookie: laura, form: { op: 'use', code: 'CL-F4KE-2A3B', sure: '1' } });
  assert.equal(again.location, '/bon/CL-F4KE-2A3B');
  const ivana = await login(t);
  const red = await call(t.d, '/bon/CL-F4KE-2A3B?ok=use', { cookie: ivana });
  assert.match(red.text, /DÉJÀ UTILISÉ/); assert.match(red.text, /11 janvier 2027 à 11:00/); assert.match(red.text, /Laura/);
  const pub = await call(t.d, '/bon/CL-F4KE-2A3B');
  assert.match(pub.text, /already been used/); assert.doesNotMatch(pub.text, /Laura/);
  const v = await V.getVoucher(t.store, 'CL-F4KE-2A3B');
  assert.equal(v.usedBy, 'Laura');
});

await ok('two phones tapping at the same moment: exactly one wins', async () => {
  const t = rig();
  await V.importCodes({ store: t.store, now: T0, codes: ['CL-F4KE-2A3B'], value: 'x' });
  await V.activate({ store: t.store, now: T0, code: 'CL-F4KE-2A3B', from: 'G', until: '2027-12-12', by: 'Ivana' });
  const rs = await Promise.all([V.useVoucher({ store: t.store, now: T0, code: 'CL-F4KE-2A3B', by: 'Laura' }), V.useVoucher({ store: t.store, now: T0, code: 'CL-F4KE-2A3B', by: 'Jordan' })]);
  assert.equal(rs.filter((r) => r.ok).length, 1);
});

await ok('block: lost or seen code is dead for good; expired is grey, the team can still use it', async () => {
  const t = rig();
  const ivana = await login(t);
  await V.importCodes({ store: t.store, now: T0, codes: ['CL-F4KE-2A3B', 'CL-F4KE-4C5D'], value: 'x' });
  await V.activate({ store: t.store, now: T0, code: 'CL-F4KE-2A3B', from: 'G', until: '2027-12-12', by: 'Ivana' });
  const ask = await call(t.d, '/bon/CL-F4KE-2A3B', { method: 'POST', cookie: ivana, form: { op: 'block', code: 'CL-F4KE-2A3B' } });
  assert.match(ask.text, /Bloquer ce bon \?/);
  await call(t.d, '/bon/CL-F4KE-2A3B', { method: 'POST', cookie: ivana, form: { op: 'block', code: 'CL-F4KE-2A3B', sure: '1', why: 'code perdu' } });
  assert.match((await call(t.d, '/bon/CL-F4KE-2A3B')).text, /has been blocked/);
  assert.equal((await V.useVoucher({ store: t.store, now: T0, code: 'CL-F4KE-2A3B', by: 'Laura' })).ok, false);
  await V.activate({ store: t.store, now: T0, code: 'CL-F4KE-4C5D', from: 'H', until: '2027-01-31', by: 'Ivana' });
  at(t.d, Date.parse('2027-02-02T10:00:00Z'));
  assert.match((await call(t.d, '/bon/CL-F4KE-4C5D')).text, /has expired/);
  assert.match((await call(t.d, '/bon/CL-F4KE-4C5D', { cookie: ivana })).text, /Utiliser quand même/);
  assert.equal((await V.useVoucher({ store: t.store, now: t.d.now, code: 'CL-F4KE-4C5D', by: 'Ivana' })).ok, true);
});

await ok('no cookie, no button: a stranger cannot use, activate or block; other sites cannot post', async () => {
  const t = rig();
  await V.importCodes({ store: t.store, now: T0, codes: ['CL-F4KE-2A3B'], value: 'x' });
  await V.activate({ store: t.store, now: T0, code: 'CL-F4KE-2A3B', from: 'G', until: '2027-12-12', by: 'Ivana' });
  const r = await call(t.d, '/bon/CL-F4KE-2A3B', { method: 'POST', form: { op: 'use', code: 'CL-F4KE-2A3B', sure: '1' } });
  assert.equal(r.status, 401);
  const pub = await call(t.d, '/bon/CL-F4KE-2A3B');
  assert.doesNotMatch(pub.text, /Utiliser ce bon/);
  const ivana = await login(t);
  const evil = await call(t.d, '/bon/CL-F4KE-2A3B', { method: 'POST', cookie: ivana, origin: 'https://evil.example', form: { op: 'use', code: 'CL-F4KE-2A3B', sure: '1' } });
  assert.equal(evil.status, 403);
  assert.equal(V.state(await V.getVoucher(t.store, 'CL-F4KE-2A3B'), T0), 'valid');
});

await ok('typed codes go to their page; guessing is slowed down after 60 scans', async () => {
  const t = rig();
  const r = await call(t.d, '/api/bon?page=equipe&code=clF4ke2a3b');
  assert.equal(r.location, '/bon/CL-F4KE-2A3B');
  assert.equal((await call(t.d, '/api/bon?page=home&code=nope')).location, '/bon?bad=1');
  assert.match((await call(t.d, '/api/bon?page=home')).text, /Check a gift voucher/);
  for (let i = 0; i < 60; i++) await call(t.d, '/bon/CL-' + 'ABCD-EFG' + 'HJKMNPQRST'[i % 10], { ip: '9.9.9.9' });
  assert.equal((await call(t.d, '/bon/CL-ABCD-EFGH', { ip: '9.9.9.9' })).status, 429);
  assert.equal((await call(t.d, '/bon/CL-ABCD-EFGH', { ip: '8.8.8.8' })).status, 404);
});

await ok('the script door (cron secret): import batch 1 and activate the paid one; wrong secret gets no data', async () => {
  const t = rig();
  const r = await call(t.d, '/api/bon?op=import', { method: 'POST', auth: 'Bearer cron-test', json: { codes: ['CL-F4KE-2A3B', 'CL-F4KE-4C5D'], value: '1 cours barista Hobby · 175 €', batch: 'lot 1', activate: [{ code: 'CL-F4KE-2A3B', from: 'Georgiana Buturoiu', until: '2027-12-12' }] } });
  const j = JSON.parse(r.text);
  assert.deepEqual(j.added, ['CL-F4KE-2A3B', 'CL-F4KE-4C5D']); assert.equal(j['CL-F4KE-2A3B'], true);
  const list = JSON.parse((await call(t.d, '/api/bon?op=list', { auth: 'Bearer cron-test' })).text);
  assert.deepEqual(list.vouchers.map((v) => v.state), ['valid', 'unsold']);
  const no = await call(t.d, '/api/bon?op=list', { auth: 'Bearer wrong' });
  assert.doesNotMatch(no.text, /CL-2KMA/);
});

await ok('team list: counts, codes, latest actions; admin can create new codes', async () => {
  const t = rig();
  const ivana = await login(t);
  const g = await call(t.d, '/api/bon?page=equipe', { method: 'POST', cookie: ivana, form: { op: 'generate', n: '3', value: '1 cours barista Hobby · 175 €', batch: 'lot 2' } });
  assert.equal(g.location, '/bon/equipe?added=3');
  const all = await V.listVouchers(t.store);
  assert.equal(all.length, 3);
  await V.activate({ store: t.store, now: T0, code: all[0].code, from: 'Georgiana', until: '2027-12-12', by: 'Ivana' });
  const p = await call(t.d, '/api/bon?page=equipe&added=3', { cookie: ivana });
  assert.match(p.text, /3 code\(s\) ajouté\(s\)/);
  assert.match(p.text, /<b>1<\/b>valables/); assert.match(p.text, /<b>2<\/b>pas vendus/);
  assert.match(p.text, new RegExp(all[1].code)); assert.match(p.text, /activé/);
  assert.match(p.text, /Créer de nouveaux codes/);
});

await ok('team door (Ivana, 14 Dec): www.cereallovers.lu/equipe leads to the team login, and the footer links to it (on every page version)', async () => {
  const { readFile } = await import('node:fs/promises');
  const site = new URL('../../cereallovers-preview/', import.meta.url);
  const vj = JSON.parse(await readFile(new URL('vercel.json', site), 'utf8'));
  // live since 17 Dec 2026 (Ivana: "finish the testing period"): no more jump to the test copy, /equipe is served here
  assert.ok(!(vj.redirects || []).some((x) => x.source === '/equipe'), 'no redirect to the test copy');
  assert.ok((vj.rewrites || []).some((x) => x.source === '/equipe' && x.destination.startsWith('/api/equipe')), '/equipe is the team space');
  for (const f of ['en.html', 'index.html']) {
    const h = await readFile(new URL(f, site), 'utf8');
    assert.match(h, /<div class="legal">[\s\S]*?<a href="\/equipe">ESPACE &#201;QUIPE<\/a><\/div>/, f + ' footer link');
  }
});

await ok('codes: found even when typed without the "CL" (Ivana, 17 Dec: clients skip it)', async () => {
  assert.equal(V.normalize('F4KE-2A3B'), 'CL-F4KE-2A3B');
  assert.equal(V.normalize(' f4ke 2a3b '), 'CL-F4KE-2A3B');
  assert.equal(V.normalize('F4KE2A3B'), 'CL-F4KE-2A3B');
  assert.equal(V.normalize('IOL2-2ZGH'), '');
  assert.equal(V.normalize('F4KE-2A3'), '');
});

await ok('website (Ivana, 17 Dec: "I got a voucher, book with it" must be visible, the button just opens an e-mail): big filled "I have a voucher" buttons to /reserver in the gift block, above the dates and on every Hobby date', async () => {
  const { readFile } = await import('node:fs/promises');
  const site = new URL('../../cereallovers-preview/', import.meta.url);
  const en = await readFile(new URL('en.html', site), 'utf8');
  const css = (sel) => (en.match(new RegExp('\\n' + sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\{([^}]*)\\}')) || [])[1] || '';
  for (const sel of ['.bc-have', '.dv-btn', '.row .vb']) {
    const c = css(sel);
    assert.match(c, /background:var\(--acid\)/, sel + ' is a filled button');
    assert.match(c, /text-transform:uppercase/, sel + ' looks like our other buttons');
    assert.doesNotMatch(c, /text-decoration:underline/, sel + ' is no longer a small underlined link');
  }
  for (const f of ['en.html', 'index.html']) {
    const h = await readFile(new URL(f, site), 'utf8');
    assert.match(h, /<a class="bc-have" href="\/reserver">/, f + ' gift block');
    assert.match(h, /<section id="dates"[\s\S]*?<a class="dv-btn" href="\/reserver">[\s\S]*?id="board"/, f + ' dates: a button above the list');
    assert.match(h, /'<a class="vb" href="\/reserver\?date='/, f + ' every Hobby date');
  }
});

await ok('French is switched off (Ivana, 22 Dec 2026): no French page on the site, the home page has no language choice, old /fr and /en links land on it', async () => {
  const { readFile, access } = await import('node:fs/promises');
  const site = new URL('../../cereallovers-preview/', import.meta.url);
  await assert.rejects(access(new URL('fr.html', site)), 'fr.html is gone');
  const home = await readFile(new URL('index.html', site), 'utf8');
  assert.match(home, /<html lang="en">/);
  assert.doesNotMatch(home, /class="lang"|hreflang/);
  const to = Object.fromEntries(JSON.parse(await readFile(new URL('vercel.json', site), 'utf8')).redirects.map((r) => [r.source, r.destination]));
  assert.equal(to['/fr'], '/'); assert.equal(to['/en'], '/');
});

console.log(`\n${passed} passed`);
