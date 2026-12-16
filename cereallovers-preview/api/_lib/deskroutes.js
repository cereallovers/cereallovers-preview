// /equipe (the team desk) and the team's view of /bon/<code>: routing and the buttons.
// Logic in desk.js / team.js / vouchers.js, pages in deskpages.js.
import { readFileSync } from 'node:fs';
import crypto from 'node:crypto';
import * as V from './vouchers.js';
import * as T from './team.js';
import * as D from './desk.js';
import * as P from './deskpages.js';
import { qrRows } from './qr.js';

let COURSES = null;
export function loadCourses() {
  if (!COURSES) COURSES = JSON.parse(readFileSync(new URL('../../courses.json', import.meta.url), 'utf8'));
  return COURSES;
}
const WHY = {
  names: 'Il faut au moins un nom : pour qui, ou de la part de qui.', date: 'La date du paiement ne peut pas être dans le futur.',
  amount: 'Le montant doit être entre 5 et 2000 €.', offer: 'Choisis ce qu’on offre.', other: 'Écris ce qu’il y a sur le bon.', email: 'Cette adresse e-mail a l’air fausse.',
  seen: 'Coche « J’ai vu le paiement » pour créer le bon.', voucher: 'Ce bon n’est pas valable, on ne peut pas le réserver.', name: 'Il manque le nom.',
  paid: 'Cette commande a déjà été payée.', none: 'Commande introuvable.', bad: 'Prénom et adresse @cereallovers.lu, s’il te plaît.', 'last-admin': 'Il faut garder au moins un admin.',
  taken: 'Ce code imprimé n’est plus libre (déjà vendu, réservé ou bloqué).',
};
const enDate = (ms) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Luxembourg', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(Number(ms)));
const cap1 = (s) => { const w = String(s || '').trim().split(/\s+/)[0].slice(0, 30); return w ? w[0].toUpperCase() + w.slice(1) : ''; };
const safeNext = (s) => (/^\/(equipe|bon\/CL-)[\w/?=&.-]*$/.test(String(s || '')) ? String(s) : '');

const html = (body, status = 200, extra = {}) => new Response(body, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', 'Referrer-Policy': 'same-origin', ...extra } });
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
function redirect(to, setCookie) {
  const h = new Headers({ Location: to, 'Cache-Control': 'no-store' });
  for (const c of [].concat(setCookie || [])) h.append('Set-Cookie', c);
  return new Response(null, { status: 303, headers: h });
}
// a phone that has logged in once: the door may show the team bubbles there (never to a stranger)
const HI = 'cl_hi=1; Path=/equipe; Max-Age=34560000; Secure; SameSite=Lax';
const knownPhone = (request) => /(?:^|;\s*)cl_hi=1(?:;|$)/.test(request.headers.get('cookie') || '');
function sameOrigin(request, url) {
  const o = request.headers.get('origin');
  if (!o) return true;
  // some browsers send "null" from our own pages; their Sec-Fetch-Site says where the click came from
  if (o === 'null') return request.headers.get('sec-fetch-site') === 'same-origin';
  let h; try { h = new URL(o).host; } catch { return false; }
  return [request.headers.get('x-forwarded-host'), request.headers.get('host'), url.host].filter(Boolean).includes(h);
}

async function readLog(d) {
  return (await d.store.lrange('vlog', 12)).map((x) => { try { return JSON.parse(x); } catch { return null; } }).filter(Boolean);
}

export async function handleDesk(request, d) {
  const url = new URL(request.url), q = url.searchParams;
  const list = await T.roster(d.store, d.cfg);
  const me = V.readSession(request.headers.get('cookie'), d.cfg, d.now, list);
  const ip = (request.headers.get('x-real-ip') || request.headers.get('x-forwarded-for') || '').split(',')[0].trim();
  const demo = !d.cfg.live;
  const courses = d.courses || loadCourses();
  if (request.method === 'POST') {
    if (!sameOrigin(request, url)) return html(P.deskError(null, 'Cette action doit venir de notre site.'), 403);
    const f = Object.fromEntries(new URLSearchParams(await request.text()));
    return post(f, { me, list, d, ip, courses, demo, names: demo || knownPhone(request) });
  }
  const path = (q.get('p') ?? url.pathname.replace(/^\/(api\/)?equipe\/?/, '')).replace(/\/+$/, '');
  if (!me) {
    if (q.get('pour')) { const who = T.findByName(list, q.get('pour')); return html(P.codePage(who ? who.name : cap1(q.get('pour')), { demo, next: safeNext(q.get('next')), to: who && who.email })); }
    return html(P.loginPage(list, { demo, next: safeNext(q.get('next')) || (path ? '/equipe/' + path : ''), names: demo || knownPhone(request) }));
  }
  if (path === '') {
    const [s, next, log] = await Promise.all([D.stats(d), D.calendar(d, courses), readLog(d)]);
    return html(P.homePage(me, { s, next, log, now: d.now, demo }));
  }
  if (path === 'bons') return html(await desk(d, me, q, demo));
  let m;
  if ((m = path.match(/^attente\/(A[0-9A-Z]{6})$/))) {
    return html(P.orderPage(me, { o: await D.getOrder(d, m[1]), now: d.now, bad: WHY[q.get('bad')] || '', demo }));
  }
  if (path === 'calendrier') return html(P.calendarPage(me, { cal: await D.calendar(d, courses), now: d.now, demo }));
  if ((m = path.match(/^jour\/(\d{4}-\d{2}-\d{2})$/))) return html(await dayView(d, me, m[1], courses, q, demo));
  if (path === 'equipe') {
    if (!me.admin) return html(P.deskError(me, 'Réservé aux admins.'), 403);
    const imp = q.get('ok') === 'import' ? `${Number(q.get('added')) || 0} code(s) ajouté(s) au stock${Number(q.get('skipped')) ? ` · ${Number(q.get('skipped'))} déjà là` : ''}${Number(q.get('nbad')) ? ` · ${Number(q.get('nbad'))} illisible(s)` : ''}.` : '';
    const seen = {};
    (await d.store.hgetallMany(list.map((x) => 'seen:' + x.email))).forEach((s, i) => { seen[list[i].email] = s; });
    return html(P.teamPage(me, { list, seen, now: d.now, demo, flash: imp || (q.get('ok') ? 'C’est fait ✓' : ''), bad: WHY[q.get('bad')] || '' }));
  }
  return html(P.deskError(me, 'Cette page n’existe pas.'), 404);
}

async function desk(d, me, q, demo, extra = {}) {
  const f = ['all', 'waiting', 'valid', 'used', 'expired', 'stock'].includes(q.get('f')) ? q.get('f') : 'all';
  const all = await D.register(d, {});
  const stock = await D.register(d, { f: 'stock' });
  const counts = { all: all.length, stock: stock.length };
  for (const r of all) { const k = r.state === 'blocked' ? 'expired' : r.state; counts[k] = (counts[k] || 0) + 1; }
  const rows = await D.register(d, { f, q: q.get('q') || '' });
  const flash = q.get('ok') === 'waiting' ? 'Commande gardée « en attente ». Pas de code tant que le paiement n’est pas là.' : q.get('ok') === 'cancel' ? 'Commande annulée.' : '';
  const printed = V.normalize(q.get('code'));
  return P.deskPage(me, { rows, counts, f, q: q.get('q') || '', flash, now: d.now, demo, form: printed ? { code: printed } : {}, once: crypto.randomBytes(12).toString('hex'), ...extra });
}

async function dayView(d, me, date, courses, q, demo, extra = {}) {
  const cal = await D.calendar(d, courses);
  const s = cal.find((x) => x.date === date || x.end === date);
  const day = s ? await D.bookingsOn(d, s.date) : null;
  const flash = { book: 'Ajouté ✓', unbook: 'Retiré ✓', places: 'Places changées ✓' }[q.get('ok')] || '';
  return P.dayPage(me, { s, day, flash, bad: WHY[q.get('bad')] || '', demo, ...extra });
}

// the team's view of one voucher (also what /bon/<code> shows a logged-in phone)
export async function voucherView(d, me, code, q, extra = {}) {
  const v = await V.getVoucher(d.store, code);
  const st = V.state(v, d.now);
  const demo = !d.cfg.live;
  if (!v) return P.voucherPage(me, { v: null, code, demo });
  const base = d.cfg.base || 'https://www.cereallovers.lu';
  const until = v.validUntil ? V.ymd(Number(v.validUntil)) : '';
  const card = { to: v.to || '', from: v.from || '', message: v.message || '', value: v.value || '', lang: v.lang === 'en' ? 'en' : 'fr',
    kind: v.offer === 'hobby' || (!v.offer && v.kind === 'course') ? 'course' : 'amount', date: v.paidOn || (v.soldAt ? V.ymd(Number(v.soldAt)) : ''),
    until, code: v.code, qr: qrRows(base + '/bon/' + v.code) };
  const mail = P.voucherMail(v, v.lang, v.validUntil ? (v.lang === 'en' ? enDate(v.validUntil) : V.jour(v.validUntil)) : '').text;
  const ok = q && q.get('ok');
  const flash = { new: `Bon créé ✨ Il est valable. Plus qu’à le donner au client.`, use: 'Bon utilisé. Bon cours !', block: 'Bon bloqué.', book: 'Réservé ✓', unbook: 'Réservation annulée.' }[ok] || '';
  const sessions = await D.calendar(d, d.courses || loadCourses());
  // a plain scan keeps the extras folded; right after creating, booking or a problem they stay open
  const open = Boolean(extra.full) || ['new', 'book', 'unbook'].includes(ok) || Boolean(q && q.get('bad'));
  return P.voucherPage(me, { v, st, code, card, sessions, mail, flash, bad: WHY[q && q.get('bad')] || '', party: ok === 'new' || ok === 'use', now: d.now, demo, open, ...extra });
}

async function post(f, { me, list, d, ip, courses, demo, names }) {
  const op = f.op || '';
  if (op === 'login') {
    // a name that is not on the team is told so, instead of "look at your e-mails" with nothing sent (Ivana, 16 Dec)
    if (!T.findByName(list, f.name)) return html(P.loginPage(list, { demo, next: safeNext(f.next), bad: `Je ne trouve pas « ${(cap1(f.name) || '?').slice(0, 30)} » dans l’équipe. Tape ton prénom tel qu’il est noté dans l’espace équipe, ou demande à Ivana.` }));
    const who = T.findByName(list, f.name);
    const r = await T.requestLoginByName({ ...d, name: f.name, ip });
    return html(P.codePage(who.name, { demo, next: safeNext(f.next), to: who.email, why: r.limited ? 'limited' : '' }));
  }
  if (op === 'code') {
    const who = T.findByName(list, f.name);
    const r = who ? await V.checkLogin({ ...d, email: who.email, code: f.code6, known: true, ip }) : { ok: false, why: 'wrong' };
    if (!r.ok) return html(P.codePage(who ? who.name : cap1(f.name) || '?', { why: r.why || 'wrong', demo, next: safeNext(f.next), to: who && who.email }), 403);
    await d.store.hset('seen:' + who.email, { in: d.now });             // shown on the team page
    return redirect(safeNext(f.next) || '/equipe', [V.sessionCookie(r.session), HI]);
  }
  if (op === 'logout') return redirect('/equipe', V.clearCookie());
  if (!me) return html(P.loginPage(list, { demo, names }), 401);

  const code = V.normalize(f.code);
  const toV = (extra = '') => redirect('/bon/' + code + extra);
  if (op === 'create') {
    const r = await D.createOrder(d, f, me);
    if (!r.ok) return html(await desk(d, me, new URLSearchParams(), demo, { form: f, bad: WHY[r.why] || 'Quelque chose ne va pas.' }), 400);
    return r.voucher ? redirect('/bon/' + r.voucher.code + '?ok=new') : redirect('/equipe/bons?f=waiting&ok=waiting');
  }
  if (op === 'paid') {
    const r = await D.markPaid(d, f.id, f, me);
    return r.ok ? redirect('/bon/' + r.voucher.code + '?ok=new') : redirect(`/equipe/attente/${encodeURIComponent(f.id || '')}?bad=${r.why}`);
  }
  if (op === 'cancel') { await D.cancelOrder(d, f.id, me); return redirect('/equipe/bons?f=waiting&ok=cancel'); }
  if (op === 'use') { const r = await V.useVoucher({ ...d, code, by: me.name }); return toV(r.ok ? '?ok=use' : ''); }
  if (op === 'block') { const r = await V.block({ ...d, code, by: me.name, why: f.why || '' }); return toV(r.ok ? '?ok=block' : ''); }
  if (op === 'book') {
    const back = f.back === 'day' || !code;
    if (String(f.code || '').trim() && !code) return back ? redirect(`/equipe/jour/${encodeURIComponent(f.date || '')}?bad=voucher`) : toV('?bad=voucher');
    const r = await D.book(d, courses, { ...f, code }, me);
    if (r.ok) return back ? redirect(`/equipe/jour/${f.date}?ok=book`) : toV('?ok=book');
    if (r.why === 'full') {
      const full = { taken: r.taken, places: r.places, date: f.date, people: f.people || 1, name: f.name || '', code: f.code || '', note: f.note || '' };
      return html(back ? await dayView(d, me, f.date, courses, new URLSearchParams(), demo, { full }) : await voucherView(d, me, code, null, { full }), 409);
    }
    return back ? redirect(`/equipe/jour/${encodeURIComponent(f.date || '')}?bad=${r.why}`) : toV('?bad=' + r.why);
  }
  if (op === 'unbook') {
    const r = await D.unbook(d, f.id, me);
    return code ? toV('?ok=unbook') : redirect(`/equipe/jour/${r.date || f.date}?ok=unbook`);
  }
  if (op === 'places') { await D.setPlaces(d, f.date, f.n); return redirect(`/equipe/jour/${f.date}?ok=places`); }
  if (op === 'send') return send(f, me, d, code, demo);
  if (op === 'member-add' || op === 'member-del' || op === 'member-out' || op === 'import') {
    if (!me.admin) return html(P.deskError(me, 'Réservé aux admins.'), 403);
    if (op === 'import') {                // Ivana pastes her batch list herself: the codes never pass through anyone else
      const r = await V.importCodes({ ...d, codes: V.extractCodes(f.codes), value: '1 cours barista Hobby · 175 €', kind: 'course', batch: String(f.batch || '').slice(0, 40), by: me.name });
      return redirect(`/equipe/equipe?ok=import&added=${r.added.length}&skipped=${r.skipped.length}&nbad=${r.bad.length}`);
    }
    const r = op === 'member-add' ? await T.addMember(d.store, d.cfg, { name: f.name, email: f.email, admin: f.admin === '1' }, d.now)
      : op === 'member-out' ? await T.logoutEverywhere(d.store, d.cfg, f.email, d.now) : await T.removeMember(d.store, d.cfg, f.email);
    return redirect(r.ok ? '/equipe/equipe?ok=1' : '/equipe/equipe?bad=' + r.why);
  }
  return html(P.deskError(me, 'Action inconnue.'), 400);
}

async function send(f, me, d, code, demo) {
  const v = await V.getVoucher(d.store, code);
  if (!v || V.state(v, d.now) !== 'valid') return json({ ok: false, message: 'Ce bon n’est pas valable.' }, 400);
  const to = String(f.to || '').trim().toLowerCase();
  if (!/^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/.test(to)) return json({ ok: false, message: 'Adresse e-mail incorrecte.' }, 400);
  const png = String(f.png || ''), pdf = String(f.pdf || '');
  if (!/^[A-Za-z0-9+/=]{100,}$/.test(png) || !/^[A-Za-z0-9+/=]{100,}$/.test(pdf) || png.length + pdf.length > 4.2e6) return json({ ok: false, message: 'L’image du bon manque. Recharge la page.' }, 400);
  if ((await d.store.incrWindow('rl:send:' + me.email, 3600)) > 30) return json({ ok: false, message: 'Trop d’envois cette heure-ci.' }, 429);
  const lang = f.lang === 'en' ? 'en' : 'fr';
  const m = P.voucherMail(v, lang, lang === 'en' ? enDate(v.validUntil) : V.jour(v.validUntil));
  const file = 'bon-cereal-lovers-' + v.code;
  await d.send({ from: d.cfg.from, to, replyTo: me.email, subject: m.subject, text: m.text, html: P.mailHtml(m.text),
    attachments: [{ filename: file + '.png', content: png }, { filename: file + '.pdf', content: pdf }] });
  await d.store.hset('v:' + v.code, { sentAt: d.now, sentTo: to, sentBy: me.name, email: v.email || to });
  await d.store.lpush('vlog', JSON.stringify({ at: d.now, who: me.name, op: 'send', code: v.code, extra: '' }));
  return json({ ok: true, message: demo ? `Test : parti chez Ivana (au lieu de ${to}).` : `Envoyé à ${to}.` });
}
