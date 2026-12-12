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
  assert.equal(V.normalize(' cl 2kma-2zgh '), 'CL-2KMA-2ZGH');
  assert.equal(V.normalize('CL2KMA2ZGH'), 'CL-2KMA-2ZGH');
  assert.equal(V.normalize('CL-2KMA-2ZG0'), '');
  assert.equal(V.normalize('CL-IOL2-2ZGH'), '');
  assert.equal(V.normalize('hello'), '');
  const seen = new Set();
  for (let i = 0; i < 2000; i++) { const c = V.newCode(); assert.equal(V.normalize(c), c); seen.add(c); }
  assert.ok(seen.size > 1990);
});

await ok('settings: a preview starts with the whole team (its mail all goes to Ivana); production the four team addresses', async () => {
  const p = V.settings({ VERCEL_ENV: 'preview', LEAD_SECRET: 's' });
  assert.deepEqual(p.team, ['ivana.thill@cereallovers.lu', 'laura.lefevre@cereallovers.lu', 'jordan.pompey@cereallovers.lu', 'josy@cereallovers.lu', 'hello@cereallovers.lu']);
  const l = V.settings({ VERCEL_ENV: 'production', LEAD_SECRET: 's' });
  assert.ok(l.team.includes('laura.lefevre@cereallovers.lu') && l.team.includes('jordan.pompey@cereallovers.lu') && l.team.includes('hello@cereallovers.lu'));
  assert.deepEqual(l.admins, ['ivana.thill@cereallovers.lu', 'hello@cereallovers.lu']);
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
  const good = await call(t.d, '/api/bon?page=equipe', { method: 'POST', form: { op: 'code', email: 'laura.lefevre@cereallovers.lu', code6: code.slice(0, 3) + ' ' + code.slice(3), next: 'CL-2KMA-2ZGH' } });
  assert.equal(good.status, 303); assert.equal(good.location, '/bon/CL-2KMA-2ZGH');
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
  const csv = 'nr,code,value,valid,sold on,client\n01,CL-2KMA-2ZGH,1 cours barista Hobby 175 EUR,12 months,,Georgiana\n02,cl v9zy rngt,x\n03,CL-0000-0000,x\n04,CL-2KMA-2ZGH';
  assert.deepEqual(V.extractCodes(csv), ['CL-2KMA-2ZGH', 'cl v9zy rngt', 'CL-0000-0000', 'CL-2KMA-2ZGH']);
  const r = await call(t.d, '/api/bon?page=equipe', { method: 'POST', cookie: ivana, form: { op: 'import', codes: csv, value: '1 cours barista Hobby · 175 €', batch: 'lot 1' } });
  assert.equal(r.location, '/bon/equipe?added=2&skipped=1&bad=1');
  const laura = await login(t, 'laura.lefevre@cereallovers.lu');
  const no = await call(t.d, '/api/bon?page=equipe', { method: 'POST', cookie: laura, form: { op: 'import', codes: 'CL-6E4W-ZJX3' } });
  assert.equal(no.status, 403);
  const pub = await call(t.d, '/api/bon?code=CL-2KMA-2ZGH');
  assert.match(pub.text, /Code inconnu/);
  const team = await call(t.d, '/api/bon?code=CL-2KMA-2ZGH', { cookie: laura });
  assert.match(team.text, /PAS ENCORE ACTIVÉ/); assert.match(team.text, /Paiement reçu : activer/);
});

await ok('activate once paid: valid until the printed date; the public page never shows who gave it', async () => {
  const t = rig();
  const ivana = await login(t);
  await V.importCodes({ store: t.store, now: T0, codes: ['CL-2KMA-2ZGH'], value: '1 cours barista Hobby · 175 €' });
  const r = await call(t.d, '/bon/CL-2KMA-2ZGH', { method: 'POST', cookie: ivana, form: { op: 'activate', code: 'CL-2KMA-2ZGH', from: 'Georgiana <b>Buturoiu</b>', until: '2027-12-12' } });
  assert.equal(r.location, '/bon/CL-2KMA-2ZGH?ok=activate');
  const team = await call(t.d, '/bon/CL-2KMA-2ZGH?ok=activate', { cookie: ivana });
  assert.match(team.text, /VALABLE/); assert.match(team.text, /Georgiana &lt;b&gt;Buturoiu&lt;\/b&gt;/); assert.match(team.text, /12 décembre 2027/);
  assert.match(team.text, /demande qui l’a offert/);
  const pub = await call(t.d, '/bon/CL-2KMA-2ZGH');
  assert.match(pub.text, /Ce bon est valable/); assert.match(pub.text, /12 décembre 2027/);
  assert.doesNotMatch(pub.text, /Georgiana/);
  const twice = await V.activate({ store: t.store, now: T0, code: 'CL-2KMA-2ZGH', from: 'X', until: '2027-12-12', by: 'Ivana' });
  assert.equal(twice.ok, false);
  await V.importCodes({ store: t.store, now: T0, codes: ['CL-V9ZY-RNGT'], value: 'x' });
  const past = await call(t.d, '/bon/CL-V9ZY-RNGT', { method: 'POST', cookie: ivana, form: { op: 'activate', code: 'CL-V9ZY-RNGT', from: 'A', until: '2026-01-01' } });
  assert.equal(past.location, '/bon/CL-V9ZY-RNGT?bad=date');
});

await ok('use: asks "sure?", then once and for good; scanning again is red, for everyone', async () => {
  const t = rig();
  const laura = await login(t, 'laura.lefevre@cereallovers.lu');
  await V.importCodes({ store: t.store, now: T0, codes: ['CL-2KMA-2ZGH'], value: '1 cours barista Hobby · 175 €' });
  await V.activate({ store: t.store, now: T0, code: 'CL-2KMA-2ZGH', from: 'Georgiana', until: '2027-12-12', by: 'Ivana' });
  const ask = await call(t.d, '/bon/CL-2KMA-2ZGH', { method: 'POST', cookie: laura, form: { op: 'use', code: 'CL-2KMA-2ZGH' } });
  assert.match(ask.text, /Utiliser ce bon \?/); assert.match(ask.text, /Oui, utiliser maintenant/);
  assert.equal(V.state(await V.getVoucher(t.store, 'CL-2KMA-2ZGH'), T0), 'valid', 'nothing happens before "yes"');
  at(t.d, T0 + 30 * 864e5);
  const yes = await call(t.d, '/bon/CL-2KMA-2ZGH', { method: 'POST', cookie: laura, form: { op: 'use', code: 'CL-2KMA-2ZGH', sure: '1' } });
  assert.equal(yes.location, '/bon/CL-2KMA-2ZGH?ok=use');
  const done = await call(t.d, '/bon/CL-2KMA-2ZGH?ok=use', { cookie: laura });
  assert.match(done.text, /C’est fait/); assert.match(done.text, /par Laura/);
  const again = await call(t.d, '/bon/CL-2KMA-2ZGH', { method: 'POST', cookie: laura, form: { op: 'use', code: 'CL-2KMA-2ZGH', sure: '1' } });
  assert.equal(again.location, '/bon/CL-2KMA-2ZGH');
  const ivana = await login(t);
  const red = await call(t.d, '/bon/CL-2KMA-2ZGH?ok=use', { cookie: ivana });
  assert.match(red.text, /DÉJÀ UTILISÉ/); assert.match(red.text, /11 janvier 2027 à 11:00/); assert.match(red.text, /Laura/);
  const pub = await call(t.d, '/bon/CL-2KMA-2ZGH');
  assert.match(pub.text, /déjà été utilisé/); assert.doesNotMatch(pub.text, /Laura/);
  const v = await V.getVoucher(t.store, 'CL-2KMA-2ZGH');
  assert.equal(v.usedBy, 'Laura');
});

await ok('two phones tapping at the same moment: exactly one wins', async () => {
  const t = rig();
  await V.importCodes({ store: t.store, now: T0, codes: ['CL-2KMA-2ZGH'], value: 'x' });
  await V.activate({ store: t.store, now: T0, code: 'CL-2KMA-2ZGH', from: 'G', until: '2027-12-12', by: 'Ivana' });
  const rs = await Promise.all([V.useVoucher({ store: t.store, now: T0, code: 'CL-2KMA-2ZGH', by: 'Laura' }), V.useVoucher({ store: t.store, now: T0, code: 'CL-2KMA-2ZGH', by: 'Jordan' })]);
  assert.equal(rs.filter((r) => r.ok).length, 1);
});

await ok('block: lost or seen code is dead for good; expired is grey, the team can still use it', async () => {
  const t = rig();
  const ivana = await login(t);
  await V.importCodes({ store: t.store, now: T0, codes: ['CL-2KMA-2ZGH', 'CL-V9ZY-RNGT'], value: 'x' });
  await V.activate({ store: t.store, now: T0, code: 'CL-2KMA-2ZGH', from: 'G', until: '2027-12-12', by: 'Ivana' });
  const ask = await call(t.d, '/bon/CL-2KMA-2ZGH', { method: 'POST', cookie: ivana, form: { op: 'block', code: 'CL-2KMA-2ZGH' } });
  assert.match(ask.text, /Bloquer ce bon \?/);
  await call(t.d, '/bon/CL-2KMA-2ZGH', { method: 'POST', cookie: ivana, form: { op: 'block', code: 'CL-2KMA-2ZGH', sure: '1', why: 'code perdu' } });
  assert.match((await call(t.d, '/bon/CL-2KMA-2ZGH')).text, /a été bloqué/);
  assert.equal((await V.useVoucher({ store: t.store, now: T0, code: 'CL-2KMA-2ZGH', by: 'Laura' })).ok, false);
  await V.activate({ store: t.store, now: T0, code: 'CL-V9ZY-RNGT', from: 'H', until: '2027-01-31', by: 'Ivana' });
  at(t.d, Date.parse('2027-02-02T10:00:00Z'));
  assert.match((await call(t.d, '/bon/CL-V9ZY-RNGT')).text, /a expiré/);
  assert.match((await call(t.d, '/bon/CL-V9ZY-RNGT', { cookie: ivana })).text, /Utiliser quand même/);
  assert.equal((await V.useVoucher({ store: t.store, now: t.d.now, code: 'CL-V9ZY-RNGT', by: 'Ivana' })).ok, true);
});

await ok('no cookie, no button: a stranger cannot use, activate or block; other sites cannot post', async () => {
  const t = rig();
  await V.importCodes({ store: t.store, now: T0, codes: ['CL-2KMA-2ZGH'], value: 'x' });
  await V.activate({ store: t.store, now: T0, code: 'CL-2KMA-2ZGH', from: 'G', until: '2027-12-12', by: 'Ivana' });
  const r = await call(t.d, '/bon/CL-2KMA-2ZGH', { method: 'POST', form: { op: 'use', code: 'CL-2KMA-2ZGH', sure: '1' } });
  assert.equal(r.status, 401);
  const pub = await call(t.d, '/bon/CL-2KMA-2ZGH');
  assert.doesNotMatch(pub.text, /Utiliser ce bon/);
  const ivana = await login(t);
  const evil = await call(t.d, '/bon/CL-2KMA-2ZGH', { method: 'POST', cookie: ivana, origin: 'https://evil.example', form: { op: 'use', code: 'CL-2KMA-2ZGH', sure: '1' } });
  assert.equal(evil.status, 403);
  assert.equal(V.state(await V.getVoucher(t.store, 'CL-2KMA-2ZGH'), T0), 'valid');
});

await ok('typed codes go to their page; guessing is slowed down after 60 scans', async () => {
  const t = rig();
  const r = await call(t.d, '/api/bon?page=equipe&code=cl2kma2zgh');
  assert.equal(r.location, '/bon/CL-2KMA-2ZGH');
  assert.equal((await call(t.d, '/api/bon?page=home&code=nope')).location, '/bon?bad=1');
  assert.match((await call(t.d, '/api/bon?page=home')).text, /Vérifier un bon cadeau/);
  for (let i = 0; i < 60; i++) await call(t.d, '/bon/CL-' + 'ABCD-EFG' + 'HJKMNPQRST'[i % 10], { ip: '9.9.9.9' });
  assert.equal((await call(t.d, '/bon/CL-ABCD-EFGH', { ip: '9.9.9.9' })).status, 429);
  assert.equal((await call(t.d, '/bon/CL-ABCD-EFGH', { ip: '8.8.8.8' })).status, 404);
});

await ok('the script door (cron secret): import batch 1 and activate the paid one; wrong secret gets no data', async () => {
  const t = rig();
  const r = await call(t.d, '/api/bon?op=import', { method: 'POST', auth: 'Bearer cron-test', json: { codes: ['CL-2KMA-2ZGH', 'CL-V9ZY-RNGT'], value: '1 cours barista Hobby · 175 €', batch: 'lot 1', activate: [{ code: 'CL-2KMA-2ZGH', from: 'Georgiana Buturoiu', until: '2027-12-12' }] } });
  const j = JSON.parse(r.text);
  assert.deepEqual(j.added, ['CL-2KMA-2ZGH', 'CL-V9ZY-RNGT']); assert.equal(j['CL-2KMA-2ZGH'], true);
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

console.log(`\n${passed} passed`);
