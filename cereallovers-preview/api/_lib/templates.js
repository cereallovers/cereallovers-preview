// The French emails and the "J'ai répondu" page. Short, warm, plain. Laura is "tu".
import { quand, quandCourt, duree, cours, session, esc, qui, nb } from './fr.js';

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

function wrap(inner, foot) {
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#fff">
<div style="max-width:520px;margin:0 auto;padding:22px 18px;font:16px/1.5 Helvetica,Arial,sans-serif;color:${INK}">
${nb(inner)}
<p style="margin:26px 0 0;padding-top:12px;border-top:1px solid #eee;font-size:13px;color:#888">${nb(foot)}</p>
</div></body></html>`;
}

// ---------- 1. new request, to Laura (cc hello@), reply goes to the customer ----------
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
  `Demande reçue ${esc(quand(lead.created))} par le site. hello@ est en copie.`);
  const text = `Salut Laura,

${who} aimerait des infos.

${d.text}

Pour lui répondre, appuie sur « Répondre » : ta réponse part directement chez ${who}.

Quand c'est fait, appuie ici : ${link}

Demande reçue ${quand(lead.created)} par le site. hello@ est en copie.`;
  return { subject: nb(subject), html, text: nb(text) };
}

// ---------- 2. reminder, to Laura (cc hello@), still replies to the customer ----------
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
  second ? 'Dernier rappel pour cette demande. hello@ est en copie.' : 'hello@ est en copie.');
  const text = `Salut Laura,

${second ? `${who} attend une réponse depuis ${duree(now - lead.created)} (${c}). Tu peux lui écrire aujourd'hui ?`
    : `Petite question : tu as répondu à ${who} ? Sa demande est arrivée ${quandCourt(lead.created, now)}.`}

${d.text}

Si c'est fait, appuie ici : ${link}
Sinon, « Répondre » part directement chez ${who}.`;
  return { subject: nb(subject), html, text: nb(text) };
}

// ---------- 3. report to hello@, once Laura has answered ----------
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
    : `<h1>Merci Laura !</h1><p class="sub">C'est noté pour ${esc(who)} : <b>${esc(OUTCOMES[lead.outcome] || lead.outcome)}</b>.</p><p>Plus de rappel pour cette demande. hello@ est prévenu.</p>`);
}

export function errorPage(msg) {
  return page('Oups', `<h1>Oups.</h1><p>${esc(msg)}</p><p class="small">Le lien vient d'un e-mail « Demandes Cereal Lovers » ? Essaie de l'ouvrir à nouveau depuis l'e-mail.</p>`);
}
