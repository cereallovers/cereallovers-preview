// "Book your Saturday with your gift voucher" (/reserver), for the person who received the voucher.
// They type the code, pick a Hobby Saturday before the voucher's end date, leave a name and an email:
// booked at once, Laura gets an email (hello@ in copy), they get a confirmation. One voucher, one booking.
// The voucher itself stays valid: it is scanned and used on the day, as before.
// Storage, the same shape as the team space (desk.js): b:<id> (the booking), zset bk:<date> (that Saturday's list),
// hash "places" (date -> places, default 8), and on the voucher v:<code> bookedFor / bookingId / bookedPeople / bookedName.
import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';
import { getVoucher, state, normalize, esc, jour, shell, big, row, ymd, htmlRes, errorPage, logOp, ATELIER, atelierBox } from './vouchers.js';

export const DEFAULT_PLACES = 8;
const TZ = 'Europe/Luxembourg';
const TEST_TO = 'ivana.thill@cereallovers.lu';
const BASE = 'https://www.cereallovers.lu';

let COURSES = null;
// the course file sits next to the site; if the server copy lacks it, read the public one
export async function loadCourses(base = BASE) {
  if (COURSES) return COURSES;
  try { COURSES = JSON.parse(readFileSync(new URL('../../courses.json', import.meta.url), 'utf8')); }
  catch { COURSES = await (await fetch((base || BASE) + '/courses.json')).json(); }
  return COURSES;
}
const L = (x) => (x && typeof x === 'object' ? x.fr || x.en || '' : String(x || ''));
const cap = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);
const noon = (date) => new Date(Date.parse(date + 'T12:00:00Z'));
export const samedi = (date) => new Intl.DateTimeFormat('fr-FR', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(noon(date));
const shortDay = (date) => new Intl.DateTimeFormat('fr-FR', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short' }).format(noon(date));
const EMAIL_RE = /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]{2,}$/;

export async function bookingsOn(d, date) {
  const ids = await d.store.zrange('bk:' + date);
  const list = [];
  for (const id of ids) { const b = await d.store.hgetall('b:' + id); if (b.id && b.status === 'ok') list.push(b); }
  return { date, list, taken: list.reduce((n, b) => n + (Number(b.people) || 1), 0) };
}

// Hobby Saturdays still to come (a session closes on its own day), not closed, up to `until` ('YYYY-MM-DD'), with places
export async function saturdays(d, courses, until = '9999-12-31') {
  const today = ymd(d.now);
  const places = await d.store.hgetall('places');
  const out = [];
  for (const s of (courses.sessions || []).filter((x) => x.course === 'hobby' && !x.closed && x.start > today && x.start <= until)
    .sort((a, b) => a.start.localeCompare(b.start))) {
    const day = await bookingsOn(d, s.start);
    const n = Number(places[s.start]) || DEFAULT_PLACES;
    out.push({ date: s.start, time: L(s.time), where: L(s.where), places: n, taken: day.taken, names: day.list.map((b) => b.name), full: day.taken >= n });
  }
  return out;
}

async function canBook(d, c) {
  const v = await getVoucher(d.store, c);
  if (!v) return { why: 'unknown' };
  const st = state(v, d.now);
  if (st !== 'valid') return { why: st, v };
  if (v.kind === 'amount') return { why: 'amount', v };
  if (v.bookingId) {
    const b = await d.store.hgetall('b:' + v.bookingId);
    if (b.id && b.status === 'ok') return { why: 'already', v, b };
  }
  return { v };
}

function id6() {
  const A = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
  let s = 'B';
  for (let i = 0; i < 6; i++) s += A[crypto.randomInt(A.length)];
  return s;
}

export async function reserve(d, courses, f) {
  const c = normalize(f.get('code'));
  if (!c) return { why: 'unknown' };
  const chk = await canBook(d, c);
  if (chk.why) return { ...chk, code: c };
  const v = chk.v;
  const days = await saturdays(d, courses, ymd(Number(v.validUntil)));
  const date = String(f.get('date') || '');
  const day = days.find((x) => x.date === date);
  const form = { name: cap(f.get('name'), 80), email: cap(f.get('email'), 120).toLowerCase(), phone: cap(f.get('phone'), 40), gift: cap(f.get('gift'), 80) };
  const again = (why) => ({ why, v, code: c, days, date, form });
  if (!day) return again('date');
  if (!form.name) return again('name');
  if (!EMAIL_RE.test(form.email)) return again('email');
  if (day.full) return again('full');
  let id;
  do { id = id6(); } while (!(await d.store.hsetnx('b:' + id, 'id', id)));
  await d.store.hset('b:' + id, { date, name: form.name, people: 1, code: c, email: form.email, phone: form.phone, gift: form.gift, status: 'ok', at: d.now, by: 'site' });
  await d.store.zadd('bk:' + date, d.now, id);
  await d.store.hset('v:' + c, { bookedFor: date, bookingId: id, bookedPeople: 1, bookedName: form.name });
  await logOp(d.store, d.now, 'site', 'book', c, date + ' · ' + form.name);
  const res = { ok: true, v, code: c, id, day: { ...day, taken: day.taken + 1 }, form };
  await mailBoth(d, courses, res);
  return res;
}

// ---------- the two emails ----------
async function mailBoth(d, courses, r) {
  const s = courses.signup || {};
  const team = s.to || 'laura.lefevre@cereallovers.lu', cc = s.cc || 'hello@cereallovers.lu';
  const live = d.cfg.live;
  const t = teamMail(r), g = guestMail(r);
  const msgs = [
    { to: live ? team : TEST_TO, cc: live ? cc : undefined, replyTo: live ? r.form.email : undefined, ...t },
    { to: live ? r.form.email : TEST_TO, replyTo: team, ...g },
  ];
  for (const m of msgs) {
    if (!live) m.subject = '[test] ' + m.subject;
    try { await d.send({ from: d.cfg.from, idempotencyKey: 'book-' + r.id + '-' + (m === msgs[0] ? 'team' : 'guest'), ...m }); }
    catch (e) { console.error('booking mail:', e && e.message); }
  }
}
const htmlOf = (lines) => `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;background:#fff"><div style="max-width:520px;margin:0 auto;padding:22px 18px;font:16px/1.5 Helvetica,Arial,sans-serif;color:#000">
${lines.map((l) => l === '' ? '<div style="height:12px"></div>' : `<p style="margin:0">${esc(l)}</p>`).join('\n')}
</div></body></html>`;

export function teamMail(r) {
  const { v, code, day, form } = r;
  const lines = [
    'Nouvelle réservation sur le site, avec un bon cadeau.', '',
    `Date : ${samedi(day.date)}, ${day.time}`,
    `Nom : ${form.name}`,
    `E-mail : ${form.email}`,
    `Téléphone : ${form.phone || '-'}`,
    `Bon : ${code} (${v.value || 'cours Hobby'})`,
    `Offert par (sur le bon) : ${v.from || '-'}`,
    `Offert par (tapé par la personne) : ${form.gift || '-'}`,
    `Places prises ce samedi : ${day.taken} / ${day.places}`, '',
    'Le bon reste valable jusqu’au cours : le jour venu, scanne-le et appuie sur « Utiliser ce bon ».',
    'Pour changer la date ou annuler : réponds à la personne (répondre à cet e-mail lui écrit).',
    `Voir le bon : ${BASE}/bon/${code}`,
  ];
  return { subject: `Réservation Hobby : ${samedi(day.date)} · ${form.name}`, text: lines.join('\n'), html: htmlOf(lines) };
}

export function guestMail(r) {
  const { day, form } = r;
  const lines = [
    `Bonjour ${form.name},`, '',
    `C’est réservé : votre cours barista Hobby, le ${samedi(day.date)}.`,
    `Horaire : ${day.time}`,
    `Où : ${ATELIER.name}, ${ATELIER.street}, ${ATELIER.city} (pas au café de la Place du Théâtre)`, '',
    'Apportez votre bon cadeau, sur votre téléphone ou imprimé : nous le scannons sur place.',
    'Un empêchement ? Répondez simplement à cet e-mail.', '',
    'À très vite !',
    'L’équipe Cereal Lovers',
  ];
  return { subject: `C’est réservé : cours barista, ${samedi(day.date)}`, text: lines.join('\n'), html: htmlOf(lines) };
}

// ---------- the pages ----------
const HEAD = 'réserver';
const contact = (courses) => (courses.signup && courses.signup.to) || 'laura.lefevre@cereallovers.lu';

function codeStep(q, flash = '') {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(q.get('date') || '') ? q.get('date') : '';
  return shell('Réserver votre cours', `<h1 style="font-size:26px;margin:0 0 6px">Réserver votre cours</h1>
<p class="soft" style="margin-top:0">Avec un bon cadeau Cereal Lovers : tapez le code imprimé sur le bon (CL-XXXX-XXXX), puis choisissez votre samedi.</p>
<p class="small" style="margin-top:4px">Booking with a gift voucher: type the code printed on it, then pick your Saturday.</p>
${flash ? `<div class="flash">${flash}</div>` : ''}
<form method="get" action="/reserver"><input name="code" placeholder="CL-XXXX-XXXX" autocapitalize="characters" autocomplete="off" required>${date ? `<input type="hidden" name="date" value="${esc(date)}">` : ''}<button>Continuer</button></form>
${atelierBox()}
<p class="small">Pas encore de bon ? Les dates et les cours sont sur <a href="${BASE}/#dates">cereallovers.lu</a>.</p>`, HEAD);
}

function statePage(why, c, courses, b) {
  const code = c ? `<div class="code">${esc(c)}</div>` : '';
  const ask = `<p class="soft">Une question ? Écrivez-nous : <a href="mailto:${esc(contact(courses))}">${esc(contact(courses))}</a>, ou passez au comptoir, 11C Place du Théâtre.</p>`;
  if (why === 'already') return shell('Déjà réservé', `${big('ok', '✓', 'Ce bon est déjà réservé.')}${code}
${row('Votre samedi', samedi(b.date))}${row('Au nom de', b.name)}
<p class="soft">Pour changer de date, écrivez-nous : <a href="mailto:${esc(contact(courses))}">${esc(contact(courses))}</a>. Le jour venu, apportez votre bon : nous le scannons sur place.</p>`, HEAD);
  const msg = {
    unsold: ['wait', '…', 'Ce bon n’est pas encore activé.', 'Il le sera dès que le paiement est arrivé chez nous. Réessayez un peu plus tard, ou écrivez-nous.'],
    used: ['no', '✕', 'Ce bon a déjà été utilisé.', 'Il ne peut plus servir pour une réservation.'],
    blocked: ['no', '✕', 'Ce bon a été bloqué.', 'Il ne peut plus servir. S’il est à vous, écrivez-nous.'],
    expired: ['old', '!', 'Ce bon a expiré.', 'Sa date de fin est passée. Écrivez-nous, on en parle.'],
    amount: ['wait', '!', 'Ce bon n’est pas pour un cours.', 'Il s’utilise au comptoir, 11C Place du Théâtre.'],
  }[why];
  if (!msg) return null;
  return shell('Réserver', `${big(msg[0], msg[1], msg[2])}${code}<p class="soft">${msg[3]}</p>${ask}`, HEAD);
}

const FLASH = {
  date: 'Choisissez un des samedis de la liste.',
  name: 'Écrivez votre nom, celui de la personne qui vient au cours.',
  email: 'Cet e-mail ne semble pas juste : c’est là que part la confirmation.',
  full: 'Ce samedi est complet. Choisissez-en un autre.',
};

function chooseStep(v, c, days, courses, { date = '', why = '', form = {} } = {}) {
  const radios = days.map((x) => {
    const left = x.places - x.taken;
    const note = x.full ? 'complet' : left <= 3 ? `plus que ${left} place${left > 1 ? 's' : ''}` : 'places libres';
    return `<label class="item" style="display:flex;gap:12px;align-items:center;margin:0;color:#000${x.full ? ';opacity:.45' : ''}"><input type="radio" name="date" value="${esc(x.date)}"${x.date === date && !x.full ? ' checked' : ''}${x.full ? ' disabled' : ''} required style="width:22px;height:22px;margin:0;flex:none">
<span><b style="font-size:18px">${esc(samedi(x.date))}</b><span class="l2">${esc(x.time)} · ${esc(note)}</span></span></label>`;
  }).join('');
  const none = `<div class="flash">Il n’y a plus de samedi libre avant la fin de votre bon. Écrivez-nous : <a href="mailto:${esc(contact(courses))}">${esc(contact(courses))}</a>, on trouve une solution.</div>`;
  return shell('Choisir votre samedi', `<h1 style="font-size:26px;margin:0 0 6px">Choisissez votre samedi</h1>
<div class="code">${esc(c)}</div>${row('Ce qu’il offre', v.value)}${row('Valable jusqu’au', jour(v.validUntil))}
${why ? `<div class="flash" style="margin-top:14px">${esc(FLASH[why] || '')}</div>` : ''}
${days.length ? `<form method="post" action="/reserver"><input type="hidden" name="op" value="reserve"><input type="hidden" name="code" value="${esc(c)}">
<h2>Le cours Hobby</h2>${atelierBox()}
<div class="list">${radios}</div>
<label>Votre nom (la personne qui vient au cours)<input name="name" required maxlength="80" autocomplete="name" value="${esc(form.name || '')}"></label>
<label>Votre e-mail (pour la confirmation)<input name="email" type="email" required maxlength="120" autocomplete="email" value="${esc(form.email || '')}"></label>
<label>Téléphone (facultatif, si on doit vous joindre)<input name="phone" type="tel" maxlength="40" autocomplete="tel" value="${esc(form.phone || '')}"></label>
<label>Qui vous a offert ce bon ? (son prénom)<input name="gift" maxlength="80" value="${esc(form.gift || '')}"></label>
<button>Réserver ce samedi</button></form>
<p class="small">Un bon = une place. Le jour venu, apportez votre bon (sur le téléphone ou imprimé) : nous le scannons sur place.</p>` : none}`, HEAD);
}

function donePage(r) {
  return shell('C’est réservé', `${big('ok', '✓', 'C’est réservé.')}
<p style="font-size:20px;margin:6px 0 2px"><b>${esc(samedi(r.day.date))}</b></p><p>${esc(r.day.time)}</p>${atelierBox()}
<p class="soft">Une confirmation part à ${esc(r.form.email)}. Le jour venu, apportez votre bon (sur le téléphone ou imprimé) : nous le scannons sur place.</p>
<p class="small">Un empêchement ? Répondez à l’e-mail de confirmation.</p>`, HEAD);
}

const slow = () => htmlRes(errorPage('Trop d’essais. Réessayez dans quelques minutes.'), 429);

export async function reserveGet(q, d, ip) {
  const courses = d.courses || await loadCourses(d.cfg.base);
  if (!q.get('code')) return htmlRes(codeStep(q));
  if (ip && (await d.store.incrWindow('rl:scan:' + ip, 600)) > 60) return slow();
  const c = normalize(q.get('code'));
  if (!c) return htmlRes(codeStep(q, 'Ce code n’a pas la bonne forme. Il ressemble à CL-7K3M-Q9TX.'));
  const chk = await canBook(d, c);
  if (chk.why === 'unknown') return htmlRes(codeStep(q, 'Nous ne trouvons pas ce bon. Vérifiez le code (CL-XXXX-XXXX).'), 404);
  if (chk.why) return htmlRes(statePage(chk.why, c, courses, chk.b));
  const days = await saturdays(d, courses, ymd(Number(chk.v.validUntil)));
  return htmlRes(chooseStep(chk.v, c, days, courses, { date: q.get('date') || '' }));
}

export async function reservePost(f, d, ip) {
  const courses = d.courses || await loadCourses(d.cfg.base);
  if (ip && (await d.store.incrWindow('rl:book:' + ip, 600)) > 30) return slow();
  const r = await reserve(d, courses, f);
  if (r.ok) return htmlRes(donePage(r));
  if (r.why === 'unknown') return htmlRes(codeStep(new URLSearchParams(), 'Nous ne trouvons pas ce bon. Vérifiez le code (CL-XXXX-XXXX).'), 404);
  if (r.days) return htmlRes(chooseStep(r.v, r.code, r.days, courses, r), 400);
  return htmlRes(statePage(r.why, r.code, courses, r.b));
}

// ---------- for the team ----------
export function bookedRow(v) {
  return v && v.bookedFor ? row('Réservé', samedi(v.bookedFor) + (v.bookedName ? ' · ' + v.bookedName : '')) : '';
}
export async function teamSaturdays(d) {
  const days = (await saturdays(d, d.courses || await loadCourses(d.cfg.base))).slice(0, 6);
  if (!days.length) return '';
  return `<h2>Les samedis</h2>${days.map((x) => `<div class="item"><span class="l1"><b>${esc(shortDay(x.date))}</b><span class="chip${x.full ? ' blocked' : x.taken ? ' valid' : ''}">${x.taken} / ${x.places}</span></span>${x.names.length ? `<span class="l2">${esc(x.names.join(', '))}</span>` : ''}</div>`).join('')}
<p class="small" style="margin-top:8px">Les réservations faites sur le site avec un bon. Chaque réservation arrive aussi par e-mail.</p>`;
}
