// Local test of the follow-up engine: a fake clock, storage in memory, mail captured.
// Run: node tools/leads/test.mjs [outdir]   (writes each email as an .html file to outdir for a look)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { memoryStore } from '../../cereallovers-preview/api/_lib/store.js';
import { settings, createLead, sweep, closeLead, verify, sign, weeklyDigest } from '../../cereallovers-preview/api/_lib/lead.js';
import { session, cours, duree, heureCalme, lundiMatin } from '../../cereallovers-preview/api/_lib/fr.js';
import { formPage, donePage, thankYouEmail } from '../../cereallovers-preview/api/_lib/templates.js';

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

await ok('the whole chain: saved, Laura told (no copy), reminder, last reminder copies hello@, closed, hello@ told, then silence', async () => {
  const r = rig();
  const res = await createLead({ ...r, now: T0, body, base: 'https://example.test' });
  assert.equal(res.ok, true);
  const lead = await r.store.hgetall('lead:' + res.id);
  assert.equal(lead.status, 'open'); assert.equal(lead.email, 'marie@example.lu');
  assert.equal(r.sent.length, 1);
  const m0 = r.sent[0];
  assert.equal(m0.to, 'laura@test'); assert.equal(m0.cc, undefined); assert.equal(m0.replyTo, 'marie@example.lu');
  assert.doesNotMatch(m0.html, /hello@/);
  assert.match(flat(m0.subject), /^Nouvelle demande : atelier Hobby · Marie Dupont$/);
  assert.match(m0.html, /samedi 9 janvier/); assert.match(m0.html, /J&#39;ai répondu|J'ai répondu/);
  assert.match(m0.text, /https:\/\/example\.test\/repondu\?i=/);

  assert.deepEqual(await sweep({ ...r, now: T0 + 2 * MIN }), []);
  const s1 = await sweep({ ...r, now: T0 + 3 * MIN });
  assert.deepEqual(s1.map((x) => x.step), ['reminder 1']);
  assert.match(flat(r.sent[1].subject), /^Rappel : Marie Dupont attend ta réponse \(atelier Hobby\)$/);
  assert.equal(r.sent[1].cc, undefined); assert.equal(r.sent[1].replyTo, 'marie@example.lu');
  assert.deepEqual(await sweep({ ...r, now: T0 + 4 * MIN }), []);
  const s2 = await sweep({ ...r, now: T0 + 6 * MIN });
  assert.deepEqual(s2.map((x) => x.step), ['reminder 2']);
  assert.match(flat(r.sent[2].subject), /^2e rappel : Marie Dupont attend depuis 6 minutes$/);
  assert.equal(r.sent[2].cc, 'hello@test');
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
    const ty = thankYouEmail(fresh), tyfr = thankYouEmail({ ...fresh, lang: 'fr' });
    fs.writeFileSync(path.join(out, '7-merci-client-en.html'), `<!-- Subject: ${ty.subject} -->\n` + ty.html);
    fs.writeFileSync(path.join(out, '7-merci-client-fr.html'), `<!-- Subject: ${tyfr.subject} -->\n` + tyfr.html);
  }
});

await ok('closing before the first reminder: no reminders, and hello@ only hears on Monday', async () => {
  const r = rig();
  const res = await createLead({ ...r, now: T0, body });
  const c = await closeLead({ ...r, now: T0 + MIN, id: res.id, outcome: 'repondu' });
  assert.equal(c.report.skipped, 'in the Monday summary');
  assert.match(donePage(c.lead, false), /résumé du lundi/);
  assert.deepEqual(await sweep({ ...r, now: T0 + 100 * MIN }), []);
  assert.equal(r.sent.length, 1);                       // only the request to Laura
});

await ok('the customer gets a thank-you in their language, replies go to Laura, no free text from the form', async () => {
  const r = rig({ VERCEL_ENV: 'production', LEAD_TO: '', LEAD_CC: '', REPORT_TO: '' });
  await createLead({ ...r, now: T0, body: { ...body, ps: 'BUY CHEAP WATCHES http://spam.example' } });
  assert.equal(r.sent.length, 2);
  const [laura, thanks] = r.sent;
  assert.equal(laura.to, 'laura.lefevre@cereallovers.lu'); assert.equal(laura.cc, undefined);
  assert.equal(thanks.to, 'marie@example.lu'); assert.equal(thanks.replyTo, 'laura.lefevre@cereallovers.lu');
  assert.equal(thanks.from, 'Cereal Lovers <demandes@cereallovers.lu>');
  assert.equal(thanks.subject, 'Thank you, we have your note');
  assert.match(thanks.html, /Hello Marie,/); assert.match(thanks.html, /the Hobby workshop \(Sat 9 Jan\)/);
  assert.match(thanks.html, /within 24 hours/);
  assert.doesNotMatch(thanks.html + thanks.text, /WATCHES|spam/);
  const fr = thankYouEmail({ ...body, lang: 'fr', about: 'PROFESSIONAL', session: '' });
  assert.match(flat(fr.html), /Bonjour Marie,/); assert.match(flat(fr.html), /au sujet du cours professionnel\./);
  assert.match(flat(thankYouEmail({ ...body, lang: 'fr' }).html), /au sujet de l(&#39;|')atelier Hobby \(samedi 9 janvier\)/);
  const odd = thankYouEmail({ ...body, name: 'http://x.y win', about: 'something odd' });
  assert.match(odd.html, /Hello,/); assert.match(odd.html, /about our courses/); assert.doesNotMatch(odd.html, /x\.y|odd/);
});

await ok('on a preview the thank-you only goes to a test address', async () => {
  const me = 'ivana@test.lu';
  const r = rig({ LEAD_TO: me, LEAD_CC: me, REPORT_TO: me });
  await createLead({ ...r, now: T0, body });                                     // a real customer address
  assert.deepEqual(r.sent.map((m) => m.to), [me]);
  await createLead({ ...r, now: T0, body: { ...body, email: me } });            // the tester herself
  assert.deepEqual(r.sent.map((m) => m.to), [me, me, me]);
  assert.equal(r.sent[2].subject, 'Thank you, we have your note');
});

await ok('hello@ gets one summary on Monday from 08:00, once, with what happened that week', async () => {
  const r = rig();
  const a = await createLead({ ...r, now: T0, body });                                            // Thu 10 Dec, answered
  await closeLead({ ...r, now: T0 + 5 * 60 * MIN, id: a.id, outcome: 'rdv', note: 'vient le 9 janvier' });
  await createLead({ ...r, now: T0 + 60 * MIN, body: { ...body, name: 'Paul Weber', about: 'PROFESSIONAL' } });  // still open
  const n = r.sent.length;
  const sun = Date.parse('2026-12-13T20:00:00Z'), mon7 = Date.parse('2026-12-14T06:30:00Z');
  const mon8 = Date.parse('2026-12-14T07:05:00Z'), mon9 = Date.parse('2026-12-14T08:20:00Z'), tue = Date.parse('2026-12-15T09:00:00Z');
  assert.equal(lundiMatin(sun), ''); assert.equal(lundiMatin(mon7), ''); assert.equal(lundiMatin(mon8), '2026-12-14');
  for (const t of [sun, mon7]) assert.ok(!(await sweep({ ...r, now: t })).some((x) => x.step === 'digest'));
  const d = await sweep({ ...r, now: mon8 });
  assert.ok(d.some((x) => x.step === 'digest' && !x.error));
  const dig = r.sent[r.sent.length - 1];
  assert.equal(dig.to, 'hello@test'); assert.equal(dig.cc, undefined);
  assert.equal(flat(dig.subject), 'Résumé de la semaine : 2 demandes, 1 en attente');
  assert.match(flat(dig.html), /Paul Weber/); assert.match(flat(dig.html), /Rendez-vous fixé/); assert.match(flat(dig.html), /vient le 9 janvier/);
  for (const t of [mon9, tue]) assert.ok(!(await sweep({ ...r, now: t })).some((x) => x.step === 'digest'));
  assert.ok(r.sent.length >= n + 1);
  if (out) fs.writeFileSync(path.join(out, '8-resume-lundi.html'), `<!-- To: ${dig.to} | Subject: ${dig.subject} -->\n` + dig.html);
  const empty = rig();
  await weeklyDigest({ ...empty, now: mon8 });
  assert.equal(flat(empty.sent[0].subject), 'Résumé de la semaine : aucune demande');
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
  assert.equal(prod.report, 'hello@cereallovers.lu'); assert.equal(prod.live, true);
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
