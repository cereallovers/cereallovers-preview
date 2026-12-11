// The emails and the "J'ai répondu" page. Short, warm, plain. Laura is "tu"; the team mails are French,
// the customer's thank-you is in the customer's language.
import { quand, quandCourt, duree, cours, session, esc, qui, nb, jour } from './fr.js';

const RED = '#F05158', INK = '#000', PINK = '#F8ABA3';

export const OUTCOMES = {
  repondu: "J'ai répondu",
  rdv: 'Rendez-vous fixé',
  rien: 'Pas de suite',
  mot: 'Autre (un mot)',
};

// ---------- pieces ----------
function details(lead) {
  const rows = [
    ['Cours', cours(lead.about)],
    lead.session ? ['Date choisie', session(lead.session)] : null,
    lead.ps ? ['Son mot', '« ' + lead.ps + ' »'] : null,
    ['E-mail', lead.email],
  ].filter(Boolean);
  const html = rows.map(([k, v]) =>
    `<tr><td style="padding:4px 12px 4px 0;color:#666;vertical-align:top;white-space:nowrap">${esc(k)}</td><td style="padding:4px 0;color:${INK}">${esc(v)}</td></tr>`).join('');
  const text = rows.map(([k, v]) => k + ' : ' + v).join('\n');
  return { html: `<table role="presentation" style="border-collapse:collapse;font-size:16px;line-height:1.45;margin:14px 0 18px">${html}</table>`, text };
}

function button(href, label) {
  return `<table role="presentation" style="border-collapse:collapse;margin:22px 0 8px"><tr><td style="border-radius:999px;background:${RED}">
<a href="${esc(href)}" style="display:inline-block;padding:15px 28px;font:600 18px/1 Helvetica,Arial,sans-serif;color:#fff;text-decoration:none;border-radius:999px">${esc(label)}</a>
</td></tr></table>`;
}

function wrap(inner, foot, lang = 'fr') {
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#fff">
<div style="max-width:520px;margin:0 auto;padding:22px 18px;font:16px/1.5 Helvetica,Arial,sans-serif;color:${INK}">
${lang === 'fr' ? nb(inner) : inner}
${foot ? `<p style="margin:26px 0 0;padding-top:12px;border-top:1px solid #eee;font-size:13px;color:#888">${lang === 'fr' ? nb(foot) : foot}</p>` : ''}
</div></body></html>`;
}

// ---------- 1. new request, to Laura only, reply goes to the customer ----------
export function newLeadEmail(lead, link) {
  const d = details(lead), who = qui(lead);
  const subject = `Nouvelle demande : ${cours(lead.about)} · ${who}`;
  const html = wrap(`
<p style="margin:0 0 10px;font-size:18px">Salut Laura,</p>
<p style="margin:0"><b>${esc(who)}</b> aimerait des infos.</p>
${d.html}
<p style="margin:0">Pour lui répondre, appuie simplement sur <b>« Répondre »</b> : ta réponse part directement chez ${esc(who)}.</p>
<p style="margin:12px 0 0">Quand c'est fait :</p>
${button(link, "J'ai répondu")}`,
  `Demande reçue ${esc(quand(lead.created))} par le site.`);
  const text = `Salut Laura,

${who} aimerait des infos.

${d.text}

Pour lui répondre, appuie sur « Répondre » : ta réponse part directement chez ${who}.

Quand c'est fait, appuie ici : ${link}

Demande reçue ${quand(lead.created)} par le site.`;
  return { subject: nb(subject), html, text: nb(text) };
}

// ---------- 2. reminder, to Laura; the last one (72 h) copies hello@. Still replies to the customer ----------
export function reminderEmail(lead, link, n, now) {
  const d = details(lead), who = qui(lead), c = cours(lead.about);
  const second = n === 2;
  const subject = second
    ? `2e rappel : ${who} attend depuis ${duree(now - lead.created)}`
    : `Rappel : ${who} attend ta réponse (${c})`;
  const intro = second
    ? `<p style="margin:0"><b>${esc(who)}</b> attend une réponse depuis <b>${esc(duree(now - lead.created))}</b> (${esc(c)}). Tu peux lui écrire aujourd'hui ?</p>`
    : `<p style="margin:0">Petite question : tu as répondu à <b>${esc(who)}</b> ? Sa demande est arrivée ${esc(quandCourt(lead.created, now))}.</p>`;
  const html = wrap(`
<p style="margin:0 0 10px;font-size:18px">Salut Laura,</p>
${intro}
${d.html}
<p style="margin:0">Si c'est fait, appuie juste sur le bouton. Sinon, <b>« Répondre »</b> part directement chez ${esc(who)}.</p>
${button(link, "J'ai répondu")}`,
  second ? 'Dernier rappel pour cette demande. hello@ est en copie.' : '');
  const text = `Salut Laura,

${second ? `${who} attend une réponse depuis ${duree(now - lead.created)} (${c}). Tu peux lui écrire aujourd'hui ?`
    : `Petite question : tu as répondu à ${who} ? Sa demande est arrivée ${quandCourt(lead.created, now)}.`}

${d.text}

Si c'est fait, appuie ici : ${link}
Sinon, « Répondre » part directement chez ${who}.`;
  return { subject: nb(subject), html, text: nb(text) };
}

// ---------- 3. report to hello@ when Laura answers a request hello@ was alerted about (72 h) ----------
export function reportEmail(lead, now) {
  const who = qui(lead), c = cours(lead.about);
  const outcome = OUTCOMES[lead.outcome] || lead.outcome;
  const reminders = [lead.r1, lead.r2].filter((x) => x && x !== 'skipped').length;
  const subject = `Laura a répondu à ${who} (${c})`;
  const rows = [
    ['Résultat', outcome],
    lead.note ? ['Son mot', '« ' + lead.note + ' »'] : null,
    ['Délai', duree(now - lead.created) + (reminders ? ` (${reminders} rappel${reminders > 1 ? 's' : ''})` : ' (sans rappel)')],
    ['Demande', `${c}${lead.session ? ', ' + session(lead.session) : ''}`],
    ['Client', `${lead.name ? lead.name + ' · ' : ''}${lead.email}`],
  ].filter(Boolean);
  const html = wrap(`
<p style="margin:0 0 10px;font-size:18px">Bonjour,</p>
<p style="margin:0">Laura s'est occupée de la demande de <b>${esc(who)}</b>.</p>
<table role="presentation" style="border-collapse:collapse;font-size:16px;line-height:1.45;margin:14px 0 6px">${rows.map(([k, v]) =>
    `<tr><td style="padding:4px 12px 4px 0;color:#666;vertical-align:top;white-space:nowrap">${esc(k)}</td><td style="padding:4px 0">${esc(v)}</td></tr>`).join('')}</table>
<p style="margin:12px 0 0;color:#444">Rien d'autre à faire.</p>`,
  `Demande reçue ${esc(quand(lead.created))}, réglée ${esc(quand(now))}.`);
  const text = `Laura s'est occupée de la demande de ${who}.

${rows.map(([k, v]) => k + ' : ' + v).join('\n')}

Rien d'autre à faire.`;
  return { subject: nb(subject), html, text: nb(text) };
}

// ---------- 4. thank-you to the customer, in their language; replies go to Laura ----------
// Only fixed words from our own lists go in: no free text from the form, so nobody can use it to mail others.
const COURSE_EN = { 'HOBBY': 'Hobby workshop', 'PROFESSIONAL': 'Professional course', 'PROFESSIONNEL': 'Professional course',
  'PRIVATE & MASTER': 'Private & Master course', 'PRIVÉ & MASTER': 'Private & Master course', 'TEAM BUILDING': 'team building' };
const COURSE_FR = { 'HOBBY': "de l'atelier Hobby", 'PROFESSIONAL': 'du cours professionnel', 'PROFESSIONNEL': 'du cours professionnel',
  'PRIVATE & MASTER': 'du cours Privé & Master', 'PRIVÉ & MASTER': 'du cours Privé & Master', 'TEAM BUILDING': 'du team building' };
function knownCourses(about, map) {
  const parts = String(about || '').split(',').map((x) => map[x.trim().toUpperCase()]).filter(Boolean);
  return parts.length ? parts.join(', ') : '';
}
function firstName(name) {
  const w = String(name || '').trim().split(/\s+/)[0] || '';
  return /^\p{L}[\p{L}'’-]{0,24}$/u.test(w) ? w : '';
}
function safeSession(s) {
  return /^[\p{L}\d\s–-]{3,30}$/u.test(String(s || '')) ? String(s) : '';
}

export function thankYouEmail(lead) {
  const fr = String(lead.lang || '').toLowerCase().startsWith('fr');
  const name = firstName(lead.name);
  const ses = safeSession(lead.session);
  if (fr) {
    const c = knownCourses(lead.about, COURSE_FR);
    const sujet = c ? `${c}${ses ? ' (' + session(ses) + ')' : ''}` : 'de nos cours';
    const subject = 'Merci, nous avons bien reçu votre message';
    const html = wrap(`
<p style="margin:0 0 12px;font-size:18px">Bonjour${name ? ' ' + esc(name) : ''},</p>
<p style="margin:0 0 12px">Merci pour votre message au sujet ${esc(sujet)}.</p>
<p style="margin:0 0 12px"><b>Laura, de notre équipe des cours, vous répond dans les 24 heures.</b></p>
<p style="margin:0 0 12px">Si quelque chose change entre-temps, répondez simplement à cet e-mail.</p>
<p style="margin:18px 0 0">À très vite,<br>Cereal Lovers</p>`,
    'Vous recevez cet e-mail parce que vous nous avez écrit sur cereallovers.lu.', 'fr');
    const text = `Bonjour${name ? ' ' + name : ''},

Merci pour votre message au sujet ${sujet}.
Laura, de notre équipe des cours, vous répond dans les 24 heures.
Si quelque chose change entre-temps, répondez simplement à cet e-mail.

À très vite,
Cereal Lovers`;
    return { subject: nb(subject), html, text: nb(text) };
  }
  const c = knownCourses(lead.about, COURSE_EN);
  const en = (x) => x.toLowerCase().replace(/(^|\s|–|-)(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
  const about = c ? `the ${c}${ses ? ' (' + en(ses) + ')' : ''}` : 'our courses';
  const subject = 'Thank you, we have your note';
  const html = wrap(`
<p style="margin:0 0 12px;font-size:18px">Hello${name ? ' ' + esc(name) : ''},</p>
<p style="margin:0 0 12px">Thank you for your note about ${esc(about)}.</p>
<p style="margin:0 0 12px"><b>Laura from our course team will get back to you within 24 hours.</b></p>
<p style="margin:0 0 12px">If anything changes in the meantime, simply reply to this email.</p>
<p style="margin:18px 0 0">See you soon,<br>Cereal Lovers</p>`,
  'You are getting this email because you sent us a note on cereallovers.lu.', 'en');
  const text = `Hello${name ? ' ' + name : ''},

Thank you for your note about ${about}.
Laura from our course team will get back to you within 24 hours.
If anything changes in the meantime, simply reply to this email.

See you soon,
Cereal Lovers`;
  return { subject, html, text };
}

// ---------- 5. the Monday summary for hello@: one email a week instead of copies ----------
export function digestEmail({ now, since, fresh, closed, open }) {
  const avg = closed.length ? closed.reduce((s, l) => s + (Number(l.closedAt) - Number(l.created)), 0) / closed.length : 0;
  const plural = (n, one, many) => n + ' ' + (n > 1 ? many : one);
  const subject = fresh.length || open.length
    ? `Résumé de la semaine : ${plural(fresh.length, 'demande', 'demandes')}, ${open.length} en attente`
    : 'Résumé de la semaine : aucune demande';
  const stat = (n, label) => `<td style="padding:10px 14px 10px 0;vertical-align:top"><div style="font-size:30px;line-height:1;font-weight:600">${esc(n)}</div><div style="font-size:13px;color:#666;margin-top:4px">${esc(label)}</div></td>`;
  const reminders = (l) => [l.r1, l.r2].filter((x) => x && x !== 'skipped').length;
  const line = (l, extra) => `<tr><td style="padding:8px 0;border-top:1px solid #eee;vertical-align:top"><b>${esc(qui(l))}</b> · ${esc(cours(l.about))}<br><span style="color:#555">${extra}</span></td></tr>`;
  const waiting = open.map((l) => line(l, esc(`attend depuis ${duree(now - Number(l.created))}`) +
    (reminders(l) ? esc(` · ${plural(reminders(l), 'rappel envoyé', 'rappels envoyés')}`) : ''))).join('');
  const done = closed.map((l) => line(l, `<b>${esc(OUTCOMES[l.outcome] || l.outcome)}</b>` + esc(` en ${duree(Number(l.closedAt) - Number(l.created))}`) +
    (l.note ? '<br>« ' + esc(l.note) + ' »' : ''))).join('');
  const table = (rows) => `<table role="presentation" style="border-collapse:collapse;width:100%;font-size:15px;line-height:1.45;margin:6px 0 18px">${rows}</table>`;
  const html = wrap(`
<p style="margin:0 0 10px;font-size:18px">Bonjour,</p>
<p style="margin:0">Les demandes de cours du site, du ${esc(jour(since))} au ${esc(jour(now))}.</p>
<table role="presentation" style="border-collapse:collapse;margin:14px 0 18px"><tr>
${stat(fresh.length, fresh.length > 1 ? 'reçues' : 'reçue')}${stat(closed.length, closed.length > 1 ? 'réglées par Laura' : 'réglée par Laura')}${closed.length ? stat(duree(avg), 'de délai moyen') : ''}${stat(open.length, 'en attente')}
</tr></table>
${open.length ? `<p style="margin:0;font-weight:600;color:${RED}">En attente</p>${table(waiting)}` : '<p style="margin:0 0 18px">Aucune demande en attente.</p>'}
${closed.length ? `<p style="margin:0;font-weight:600">Réglées cette semaine</p>${table(done)}` : ''}
<p style="margin:0;color:#444">Rien à faire. Si une demande attend plus de 3 jours, hello@ est mis en copie du dernier rappel à Laura.</p>`,
  'Résumé envoyé chaque lundi matin par le site.');
  const text = `Bonjour,

Les demandes de cours du site, du ${jour(since)} au ${jour(now)}.
${fresh.length} reçue(s) · ${closed.length} réglée(s) par Laura${closed.length ? ' · ' + duree(avg) + ' de délai moyen' : ''} · ${open.length} en attente

${open.length ? 'En attente :\n' + open.map((l) => `- ${qui(l)} · ${cours(l.about)} · attend depuis ${duree(now - Number(l.created))}`).join('\n') : 'Aucune demande en attente.'}
${closed.length ? '\nRéglées cette semaine :\n' + closed.map((l) => `- ${qui(l)} · ${cours(l.about)} · ${OUTCOMES[l.outcome] || l.outcome} en ${duree(Number(l.closedAt) - Number(l.created))}${l.note ? ' · « ' + l.note + ' »' : ''}`).join('\n') : ''}

Rien à faire. Si une demande attend plus de 3 jours, hello@ est mis en copie du dernier rappel à Laura.`;
  return { subject: nb(subject), html, text: nb(text) };
}

// ---------- the page behind the button ----------
const PAGE_CSS = `*{box-sizing:border-box}body{margin:0;background:#fff;color:${INK};font:17px/1.45 "Helvetica Neue",Helvetica,Arial,sans-serif}
main{max-width:460px;margin:0 auto;padding:26px 20px 40px}.logo{display:block;width:150px;height:auto;margin:0 0 26px}
h1{font-size:26px;line-height:1.15;margin:0 0 6px;font-weight:600}.sub{margin:0 0 22px;color:#555}
.opt{display:flex;align-items:center;gap:12px;border:2px solid #000;border-radius:16px;padding:15px 16px;margin:0 0 10px;font-size:18px;cursor:pointer}
.opt input{width:22px;height:22px;accent-color:${RED};margin:0;flex:none}.opt:has(input:checked){background:${PINK}}
label.l{display:block;margin:18px 0 6px;color:#555;font-size:15px}
textarea{width:100%;min-height:90px;border:2px solid #000;border-radius:14px;padding:12px;font:inherit}
button{width:100%;margin:20px 0 0;border:0;border-radius:999px;background:${RED};color:#fff;font:600 19px/1 Helvetica,Arial,sans-serif;padding:18px}
.box{border:2px solid #000;border-radius:16px;padding:16px;margin:16px 0}.small{font-size:14px;color:#777;margin-top:26px}`;

function page(title, body) {
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>${esc(title)} · Cereal Lovers</title>
<link rel="icon" href="/img/favicon.svg"><style>${PAGE_CSS}</style></head>
<body><main><img class="logo" src="/el/logo.svg" alt="Cereal Lovers">${nb(body)}</main></body></html>`;
}

export function formPage(lead, i, t) {
  const who = qui(lead);
  const opts = Object.entries(OUTCOMES).map(([v, label], n) =>
    `<label class="opt"><input type="radio" name="outcome" value="${v}"${n === 0 ? ' checked' : ''}>${esc(label)}</label>`).join('');
  return page('Demande de ' + who, `
<h1>${esc(who)}</h1>
<p class="sub">${esc(cours(lead.about))}${lead.session ? ' · ' + esc(session(lead.session)) : ''}<br>demande reçue ${esc(quand(lead.created))}</p>
<form method="post" action="/repondu">
<input type="hidden" name="i" value="${esc(i)}"><input type="hidden" name="t" value="${esc(t)}">
${opts}
<label class="l" for="note">Un mot pour hello@ (si tu veux)</label>
<textarea id="note" name="note" maxlength="600" placeholder="ex. elle vient le 9 janvier avec une amie"></textarea>
<button type="submit">C'est noté</button>
</form>`);
}

export function donePage(lead, already) {
  const who = qui(lead);
  return page('Merci', already
    ? `<h1>Déjà noté.</h1><div class="box">${esc(who)} · ${esc(OUTCOMES[lead.outcome] || lead.outcome)}${lead.note ? '<br>« ' + esc(lead.note) + ' »' : ''}<br><span style="color:#777">noté ${esc(quand(lead.closedAt))}</span></div><p>Il n'y aura plus de rappel pour cette demande.</p>`
    : `<h1>Merci Laura !</h1><p class="sub">C'est noté pour ${esc(who)} : <b>${esc(OUTCOMES[lead.outcome] || lead.outcome)}</b>.</p><p>Plus de rappel pour cette demande. ${lead.r2 && lead.r2 !== 'skipped' ? 'hello@ est prévenu.' : 'hello@ le verra dans le résumé du lundi.'}</p>`);
}

export function errorPage(msg) {
  return page('Oups', `<h1>Oups.</h1><p>${esc(msg)}</p><p class="small">Le lien vient d'un e-mail « Demandes Cereal Lovers » ? Essaie de l'ouvrir à nouveau depuis l'e-mail.</p>`);
}
