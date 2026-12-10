// Local test of the follow-up engine: a fake clock, storage in memory, mail captured.
// Run: node tools/leads/test.mjs [outdir]   (writes each email as an .html file to outdir for a look)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { memoryStore } from '../../cereallovers-preview/api/_lib/store.js';
import { settings, createLead, sweep, closeLead, verify, sign } from '../../cereallovers-preview/api/_lib/lead.js';
import { session, cours, duree, heureCalme } from '../../cereallovers-preview/api/_lib/fr.js';
import { formPage, donePage } from '../../cereallovers-preview/api/_lib/templates.js';

const out = process.argv[2];
const MIN = 60000;
const flat = (s) => String(s).replace(/\u00a0/g, ' ');   // French spacing uses non-breaking spaces
let passed = 0;
const ok = (name, fn) => fn().then(() => { passed++; console.log('  ✓', name); });

function rig(envExtra = {}, failFirst = 0) {
  const store = memoryStore(), sent = [];
  let fails = failFirst;
  const send = async (m) => { if (fails > 0) { fails--; throw new Error('mail down'); } sent.push(m); return { id: 'x' }; };
  const cfg = settings({ VERCEL_ENV: 'preview', LEAD_TO: 'laura@test', LEAD_CC: 'hello@test', REPORT_TO: 'hello@test',
    REMIND1_MIN: '3', REMIND2_MIN: '6', QUIET_HOURS: '', LEAD_SECRET: 'test-secret', ...envExtra });
  return { store, send, sent, cfg };
}
// 10 Dec 2026 14:00 in Luxembourg
const T0 = Date.parse('2026-12-10T13:00:00Z');
const body = { name: 'Marie Dupont', email: 'Marie@Example.lu', about: 'HOBBY', session: 'SAT 9 JAN', ps: "J'ai une Sage à la maison, on serait deux.", page: 'website-en', lang: 'en' };

console.log('follow-up engine');

await ok('French bits read well', async () => {
  assert.equal(session('SAT 9 JAN'), 'samedi 9 janvier');
  assert.equal(session('MON 7–TUE 8 DEC'), 'lundi 7–mardi 8 décembre');
  assert.equal(session('TUE 2 MAR'), 'mardi 2 mars');
  assert.equal(cours('HOBBY, TEAM BUILDING'), 'atelier Hobby, team building');
  assert.equal(cours('everything'), 'tous les cours');
  assert.equal(duree(26 * 60 * MIN), '26 heures');
  assert.equal(duree(73 * 60 * MIN), '3 jours');
  assert.equal(heureCalme(Date.parse('2026-12-10T22:30:00Z'), '21-8'), true);   // 23:30 in Luxembourg
  assert.equal(heureCalme(Date.parse('2026-12-10T09:00:00Z'), '21-8'), false);  // 10:00
});

await ok('the honeypot keeps nothing and sends nothing', async () => {
  const r = rig();
  const res = await createLead({ ...r, now: T0, body: { ...body, company: 'spam inc' } });
  assert.equal(res.ok, true); assert.equal(r.sent.length, 0); assert.equal(r.store._h.size, 0);
});

await ok('a bad email is refused', async () => {
  const r = rig();
  const res = await createLead({ ...r, now: T0, body: { ...body, email: 'nope' } });
  assert.equal(res.ok, false); assert.equal(res.status, 400);
});

await ok('the whole chain: saved, Laura told, two reminders, closed, hello@ told, then silence', async () => {
  const r = rig();
  const res = await createLead({ ...r, now: T0, body, base: 'https://example.test' });
  assert.equal(res.ok, true);
  const lead = await r.store.hgetall('lead:' + res.id);
  assert.equal(lead.status, 'open'); assert.equal(lead.email, 'marie@example.lu');
  assert.equal(r.sent.length, 1);
  const m0 = r.sent[0];
  assert.equal(m0.to, 'laura@test'); assert.equal(m0.cc, 'hello@test'); assert.equal(m0.replyTo, 'marie@example.lu');
  assert.match(flat(m0.subject), /^Nouvelle demande : atelier Hobby · Marie Dupont$/);
  assert.match(m0.html, /samedi 9 janvier/); assert.match(m0.html, /J&#39;ai répondu|J'ai répondu/);
  assert.match(m0.text, /https:\/\/example\.test\/repondu\?i=/);

  assert.deepEqual(await sweep({ ...r, now: T0 + 2 * MIN }), []);
  const s1 = await sweep({ ...r, now: T0 + 3 * MIN });
  assert.deepEqual(s1.map((x) => x.step), ['reminder 1']);
  assert.match(flat(r.sent[1].subject), /^Rappel : Marie Dupont attend ta réponse \(atelier Hobby\)$/);
  assert.equal(r.sent[1].cc, 'hello@test'); assert.equal(r.sent[1].replyTo, 'marie@example.lu');
  assert.deepEqual(await sweep({ ...r, now: T0 + 4 * MIN }), []);
  const s2 = await sweep({ ...r, now: T0 + 6 * MIN });
  assert.deepEqual(s2.map((x) => x.step), ['reminder 2']);
  assert.match(flat(r.sent[2].subject), /^2e rappel : Marie Dupont attend depuis 6 minutes$/);
  assert.deepEqual(await sweep({ ...r, now: T0 + 9 * MIN }), []);

  const c = await closeLead({ ...r, now: T0 + 10 * MIN, id: res.id, outcome: 'rdv', note: 'elle vient le 9 avec une amie' });
  assert.equal(c.ok, true); assert.equal(c.report.sent, true);
  const rep = r.sent[3];
  assert.equal(rep.to, 'hello@test'); assert.equal(rep.cc, undefined); assert.equal(rep.replyTo, 'laura@test');
  assert.match(flat(rep.subject), /^Laura a répondu à Marie Dupont \(atelier Hobby\)$/);
  assert.match(rep.html, /Rendez-vous fixé/); assert.match(rep.html, /2 rappels/); assert.match(rep.html, /elle vient le 9/);
  assert.equal((await r.store.hgetall('lead:' + res.id)).status, 'closed');
  assert.deepEqual(await r.store.zrange('open'), []);
  assert.deepEqual(await sweep({ ...r, now: T0 + 999 * MIN }), []);
  const again = await closeLead({ ...r, now: T0 + 11 * MIN, id: res.id, outcome: 'rien' });
  assert.equal(again.already, true); assert.equal(r.sent.length, 4);

  if (out) {
    fs.mkdirSync(out, { recursive: true });
    const names = ['1-nouvelle-demande', '2-rappel-24h', '3-rappel-72h', '4-rapport-hello'];
    r.sent.forEach((m, i) => fs.writeFileSync(path.join(out, names[i] + '.html'),
      `<!-- To: ${m.to} | Cc: ${m.cc || '-'} | Reply-To: ${m.replyTo || '-'} | Subject: ${m.subject} -->\n` + m.html));
    const fresh = { ...lead, created: String(T0) };
    fs.writeFileSync(path.join(out, '5-page-jai-repondu.html'), formPage(fresh, res.id, 't'));
    fs.writeFileSync(path.join(out, '6-page-merci.html'), donePage({ ...fresh, outcome: 'rdv', closedAt: String(T0 + 10 * MIN) }, false));
  }
});

await ok('closing before the first reminder means no reminders at all', async () => {
  const r = rig();
  const res = await createLead({ ...r, now: T0, body });
  await closeLead({ ...r, now: T0 + MIN, id: res.id, outcome: 'repondu' });
  assert.deepEqual(await sweep({ ...r, now: T0 + 100 * MIN }), []);
  assert.equal(r.sent.length, 2);                       // the request + the report
  assert.match(r.sent[1].html, /sans rappel/);
});

await ok('if mail is down at the start, the request is still saved and Laura is told on the next sweep', async () => {
  const r = rig({}, 1);
  const res = await createLead({ ...r, now: T0, body });
  assert.equal(res.ok, true); assert.ok(res.told.error);
  assert.equal(r.sent.length, 0);
  const s = await sweep({ ...r, now: T0 + 2.5 * MIN });
  assert.equal(s[0].step, 'new'); assert.equal(s[0].sent, true); assert.equal(r.sent.length, 1);
});

await ok('a failed reminder is tried again on the next sweep', async () => {
  const r = rig();
  const res = await createLead({ ...r, now: T0, body });
  const real = r.send; let down = true;
  const flaky = async (m) => { if (down) { down = false; throw new Error('mail down'); } return real(m); };
  const a = await sweep({ ...r, send: flaky, now: T0 + 3 * MIN });
  assert.ok(a[0].error);
  const b = await sweep({ ...r, send: flaky, now: T0 + 4 * MIN });
  assert.equal(b[0].step, 'reminder 1'); assert.ok(!b[0].error);
  assert.equal(r.sent.length, 2);
  void res;
});

await ok('no reminders at night in Luxembourg; it waits for the morning', async () => {
  const r = rig({ QUIET_HOURS: '21-8' });
  const night = Date.parse('2026-12-10T20:30:00Z');    // 21:30 in Luxembourg
  await createLead({ ...r, now: night, body });
  assert.deepEqual(await sweep({ ...r, now: night + 10 * MIN }), []);
  const morning = Date.parse('2026-12-11T07:05:00Z');  // 08:05
  assert.deepEqual((await sweep({ ...r, now: morning })).map((x) => x.step), ['reminder 2']);
});

await ok('a preview with no test addresses sends nothing to anybody', async () => {
  const r = rig({ LEAD_TO: '', LEAD_CC: '', REPORT_TO: '' });
  const res = await createLead({ ...r, now: T0, body });
  assert.equal(res.ok, true); assert.equal(r.sent.length, 0);
  await sweep({ ...r, now: T0 + 100 * MIN });
  assert.equal(r.sent.length, 0);
  const prod = settings({ VERCEL_ENV: 'production' });
  assert.equal(prod.to, 'laura.lefevre@cereallovers.lu'); assert.equal(prod.cc, 'hello@cereallovers.lu');
  assert.equal(prod.r1, 24 * 60 * MIN); assert.equal(prod.r2, 72 * 60 * MIN);
});

await ok('the button link cannot be forged', async () => {
  const t = sign('abc', 'k');
  assert.equal(verify('abc', t, 'k'), true);
  assert.equal(verify('abd', t, 'k'), false);
  assert.equal(verify('abc', t, 'other'), false);
  assert.equal(verify('abc', 'x', 'k'), false);
});

console.log(passed + ' passed');
