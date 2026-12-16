// The team desk's pages (French, for the team). Plain HTML; the card drawing and the little
// animations are in /desk/desk.js, the look in /desk/desk.css.
import { esc, jour, court, heure, ymd } from './vouchers.js';
import { OFFERS, THEMES, PAYS, DEFAULT_PLACES } from './desk.js';

const TZ = 'Europe/Luxembourg';
const nb = (s) => String(s).replace(/ ([?:!;»])/g, ' $1');
const json = (o) => JSON.stringify(o).replace(/</g, '\\u003c');
const STATE = { valid: 'valable', used: 'utilisé', waiting: 'en attente', expired: 'expiré', blocked: 'bloqué', unsold: 'en stock', unknown: 'inconnu' };
const COURSE = { hobby: 'Hobby', pro: 'Pro', master: 'Master', team: 'Team building' };
const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const DAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];

export function dayName(date) {               // '2027-01-09' -> 'samedi 9 janvier 2027'
  const [y, m, d] = date.split('-').map(Number);
  return `${DAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]} ${d} ${MONTHS[m - 1]} ${y}`;
}
const MON = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const shortDay = (date) => { const [, m, d] = date.split('-').map(Number); return `${d} ${MON[m - 1]}`; };
function ago(ms, now) {
  const s = (now - ms) / 1000;
  if (s < 90) return 'à l’instant';
  if (s < 3600) return `il y a ${Math.round(s / 60)} min`;
  if (s < 86400 && ymd(ms) === ymd(now)) return `aujourd’hui ${heure(ms)}`;
  if (ymd(ms) === ymd(now - 864e5)) return `hier ${heure(ms)}`;
  return court(ms);
}
const hourLux = (now) => Number(new Intl.DateTimeFormat('fr-FR', { timeZone: TZ, hour: '2-digit', hour12: false }).format(new Date(now)));
const LINES = [
  'Un espresso, deux cœurs en latte art, trois bons vendus ?',
  'Le lait se mousse, les bons se vendent.',
  'Petit rappel : un code, c’est comme de l’argent liquide.',
  'Aujourd’hui on extrait, on sourit, on scanne.',
  'Chaque bon vendu, c’est un samedi heureux à Beggen.',
  'Café d’abord, tableaux ensuite.',
  'Le meilleur cadeau tient dans une tasse.',
  'Pas de paiement, pas de code. Facile.',
  'Un bon utilisé, c’est un bon qui a fait plaisir.',
  'Les granolas sont prêts ? Les bons aussi.',
  'Tout le monde extrait, personne ne regarde.',
  'Enjoy your day !',
];

function layout(me, tab, title, body, { party = false, demo = false } = {}) {
  const nav = me ? [['/equipe', 'Accueil', 'home'], ['/equipe/bons', 'Bons cadeaux', 'bons'], ['/equipe/calendrier', 'Calendrier', 'cal']]
    .concat(me.admin ? [['/equipe/equipe', 'L’équipe', 'team']] : [])
    .map(([h, l, k]) => `<a href="${h}"${k === tab ? ' class="on"' : ''}>${l}</a>`).join('') : '';
  return `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>${esc(title)} · Espace équipe Cereal Lovers</title>
<link rel="icon" href="/img/favicon.svg"><link rel="stylesheet" href="/fonts.css"><link rel="stylesheet" href="/desk/desk.css">
<script src="/desk/desk.js" defer></script></head><body${party ? ' data-party="1"' : ''}>
<header class="top"><div class="in"><a class="logo" href="/equipe"><img src="/el/logo.svg" alt="Cereal Lovers"><span>Espace équipe</span></a>
<nav class="nav">${nav}</nav>${me ? `<div class="me"><span class="dot" style="background:${esc(me.color)}">${esc(me.name[0] || '?')}</span><span class="nm">${esc(me.name)}</span>
<form method="post" action="/equipe"><input type="hidden" name="op" value="logout"><button>sortir</button></form></div>` : ''}</div></header>
<main class="wrap">${demo ? '<p class="flash" style="background:#fff">Copie de test : rien n’est réel. Les e-mails aux clients partent chez Ivana ; ton code de connexion, lui, arrive chez toi.</p>' : ''}${body}</main></body></html>`;
}

// ---------- login: type your first name ----------
// names: only on a phone that has logged in before (or the test copy); a stranger sees no team names
export function loginPage(list, { bad = '', next = '', demo = false, names = false } = {}) {
  const bubbles = !names ? '' : list.map((m) => `<button type="button" class="bubble" data-name="${esc(m.name)}"><i style="background:${esc(m.color)}">${esc(m.name[0])}</i>${esc(m.name)}</button>`).join('');
  return layout(null, '', 'Bonjour', `<div class="login">
<h1 class="hello">Salut ! C’est qui ?</h1><p class="soft">Tape ton prénom${bubbles ? ' (ou touche ta bulle)' : ''}. On t’envoie un code par e-mail.</p>
${bad ? `<p class="flash no">${esc(bad)}</p>` : ''}
<form method="post" action="/equipe"><input type="hidden" name="op" value="login"><input type="hidden" name="next" value="${esc(next)}">
<input class="who" id="who" name="name" placeholder="ton prénom" autocomplete="given-name" autocapitalize="words" required autofocus>
${bubbles ? `<div class="bubbles">${bubbles}</div>` : ''}
<button class="btn wide">Recevoir mon code ✉️</button></form>
<p class="soft small" style="margin-top:22px">Tu as un bon à vérifier ? <a href="/bon">Taper un code</a></p>${demo ? '<p class="soft small">Copie de test : rien n’est réel, mais ton code arrive dans ta propre boîte @cereallovers.lu.</p>' : ''}</div>`);
}

// "hello@cereallovers.lu" → "hel…@cereallovers.lu": enough for the person to know which inbox to open
const hideAddress = (email) => { const [a, b] = String(email).split('@'); return a.slice(0, 3) + '…@' + b; };
export function codePage(name, { why = '', next = '', demo = false, to = '' } = {}) {
  const msg = { wrong: 'Ce n’est pas le bon code. Réessaie.', expired: 'Ce code a expiré. Demande-en un nouveau.', tries: 'Trop d’essais. Demande un nouveau code.',
    limited: 'Tu as déjà demandé beaucoup de codes : utilise un de ceux que tu as reçus, ou réessaie dans une heure.' }[why] || '';
  const where = to ? `Un code à 6 chiffres vient de partir vers <b>${esc(hideAddress(to))}</b>.` : 'Si tu es dans l’équipe, un code à 6 chiffres vient de partir vers ton adresse @cereallovers.lu.';
  return layout(null, '', 'Ton code', `<div class="login">
<h1 class="hello">Regarde tes e-mails, ${esc(name)} ✉️</h1>
<p class="soft">${where} Il arrive en général en moins d’une minute ; regarde aussi dans les courriers indésirables. Pas besoin d’en redemander : chaque code marche 15 minutes, même si tu en as demandé un autre.${demo ? ' <b>(Copie de test : rien n’est réel, mais ce code arrive bien chez toi.)</b>' : ''}</p>
${msg ? `<p class="flash no">${msg}</p>` : ''}
<form method="post" action="/equipe"><input type="hidden" name="op" value="code"><input type="hidden" name="name" value="${esc(name)}"><input type="hidden" name="next" value="${esc(next)}">
<input class="six" name="code6" inputmode="numeric" autocomplete="one-time-code" placeholder="000 000" maxlength="7" required autofocus>
<button class="btn wide">C’est moi, j’entre</button></form>
<p class="soft small" style="margin-top:20px"><a href="/equipe">Pas reçu ? Recommencer</a></p></div>`);
}

// ---------- home ----------
export function homePage(me, { s, next, log, now, demo }) {
  const h = hourLux(now);
  const hi = h < 12 ? 'Bonjour' : h < 18 ? 'Bon après-midi' : 'Bonsoir';
  const icon = h < 12 ? '☀️' : h < 18 ? '☕' : '🌙';
  const pl = (n, one, many) => (n === 1 ? one : many);
  const line = LINES[Math.floor(now / 864e5) % LINES.length];
  const nx = next.find((x) => x.course === 'hobby');
  const what = { sell: 'a créé le bon', order: 'a noté une commande en attente', use: 'a utilisé le bon', block: 'a bloqué le bon', activate: 'a activé le bon',
    book: 'a réservé', unbook: 'a annulé une réservation', import: 'a importé', send: 'a envoyé le bon', cancel: 'a annulé la commande' };
  const items = log.slice(0, 8).map((e) => `<li><b>${esc(e.who)}</b> ${what[e.op] || esc(e.op)} ${e.code ? `<a href="/bon/${esc(e.code)}">${esc(e.code)}</a>` : ''} ${e.extra && !e.code ? esc(e.extra) : e.op === 'book' ? esc(e.extra) : ''}<em>${ago(e.at, now)}</em></li>`).join('');
  return layout(me, 'home', 'Accueil', `<h1 class="hello">${hi} ${esc(me.name)} ${icon}<small>${nb(line)}</small></h1>
<div class="tiles">
<a class="tile y" href="/equipe/bons?f=waiting"><b>${s.waiting}</b><span>${pl(s.waiting, 'attend le paiement', 'attendent le paiement')}</span><em>pas encore de code</em></a>
<a class="tile g" href="/equipe/bons?f=valid"><b>${s.valid}</b><span>${pl(s.valid, 'bon valable', 'bons valables')}</span><em>${s.booked} déjà ${pl(s.booked, 'réservé', 'réservés')}${s.soon ? ` · ${s.soon} expirent bientôt` : ''}</em></a>
<a class="tile" href="/equipe/bons?f=used"><b>${s.used}</b><span>${pl(s.used, 'bon utilisé', 'bons utilisés')}</span><em>scannés, terminés</em></a>
${nx ? `<a class="tile rs" href="/equipe/jour/${nx.date}"><b>${nx.taken}/${nx.places}</b><span>prochain Hobby</span><em>${esc(dayName(nx.date))}</em></a>` : ''}
<a class="tile t" href="/equipe/bons?f=stock"><b>${s.stock}</b><span>${pl(s.stock, 'code en stock', 'codes en stock')}</span><em>préparés à l’avance</em></a>
</div>
<div class="big-actions"><a class="btn acid" href="/equipe/bons#nouveau">+ Nouveau bon cadeau</a><a class="btn light" href="/bon">Vérifier un code</a><a class="btn light" href="/equipe/calendrier">Calendrier 2027</a></div>
<h2 class="h2">Ce qui s’est passé</h2>${items ? `<ul class="log">${items}</ul>` : '<p class="empty">Rien encore. Le premier bon, c’est pour quand ?</p>'}`, { demo });
}

// ---------- the desk: generator + list ----------
function genForm(f, today, once = '') {
  const radio = (name, opts, cur) => `<div class="seg">${Object.entries(opts).map(([k, l]) => `<label><input type="radio" name="${name}" value="${k}"${k === cur ? ' checked' : ''}><span>${l}</span></label>`).join('')}</div>`;
  return `<form id="gen" method="post" action="/equipe" autocomplete="off"><input type="hidden" name="op" value="create"><input type="hidden" name="once" value="${esc(once)}">
${f.code ? `<input type="hidden" name="code" value="${esc(f.code)}"><p class="flash">Carte déjà imprimée : ce bon prendra le code <b>${esc(f.code)}</b>.</p>` : ''}
<div class="field"><span>Ce qu’on offre</span>${radio('offer', Object.fromEntries(Object.entries(OFFERS).map(([k, v]) => [k, v.fr])), f.offer || 'hobby')}</div>
<div data-for="hobby">${radio('theme', { latte: 'latte art', espresso: 'espresso', choix: 'au choix' }, f.theme || 'choix')}</div>
<label class="field" data-for="montant" hidden><span>Montant (€)</span><input name="amount" inputmode="numeric" value="${esc(f.amount || '')}" placeholder="50"></label>
<label class="field" data-for="autre" hidden><span>Texte sur le bon</span><input name="other" maxlength="60" value="${esc(f.other || '')}" placeholder="1 cours Master privé"></label>
<div class="grid2"><label class="field"><span>Pour</span><input class="hw" name="to" maxlength="80" value="${esc(f.to || '')}" placeholder="Marie"></label>
<label class="field"><span>De la part de</span><input class="hw" name="from" maxlength="80" value="${esc(f.from || '')}" placeholder="Tom"></label></div>
<label class="field"><span>Petit mot (facultatif)</span><textarea class="hw" name="message" maxlength="300" placeholder="pour ton premier cœur en latte art !">${esc(f.message || '')}</textarea></label>
<div class="field"><span>Langue du bon</span>${radio('lang', { fr: 'Français', en: 'English' }, f.lang || 'fr')}</div>
<div class="field"><span>Payé comment ?</span>${radio('pay', Object.fromEntries(Object.entries(PAYS).map(([k, v]) => [k, v[0].toUpperCase() + v.slice(1)])), f.pay || 'comptoir')}</div>
<div class="grid2"><label class="field"><span>Date du paiement</span><input type="date" name="paidOn" max="${today}" value="${esc(f.paidOn || today)}"></label>
<label class="field"><span>Nom sur le paiement</span><input name="payName" maxlength="80" value="${esc(f.payName || '')}" placeholder="T. Muller"></label></div>
<label class="field"><span>E-mail du client (pour lui envoyer le bon)</span><input type="email" name="email" maxlength="120" value="${esc(f.email || '')}" placeholder="tom@exemple.lu"></label>
<label class="check"><input type="checkbox" name="seen" value="1"${f.seen === '1' ? ' checked' : ''}> J’ai vu le paiement arriver (au comptoir, par Wero ou sur le compte en banque)</label>
<button class="btn wide go">Créer le bon ✨</button>
<p class="soft small">Sans la case cochée, on garde la commande « en attente » : pas de code tant que l’argent n’est pas là.</p></form>`;
}

const mask = (c) => c.slice(0, 8) + '••••';
export function deskPage(me, { rows, counts, f = 'all', q = '', form = {}, flash = '', bad = '', now, demo, once = '' }) {
  const tabs = [['all', 'Tous'], ['waiting', 'En attente'], ['valid', 'Valables'], ['used', 'Utilisés'], ['expired', 'Expirés / bloqués'], ['stock', 'Stock']];
  const filt = tabs.map(([k, l]) => `<a href="/equipe/bons?f=${k}${q ? '&q=' + encodeURIComponent(q) : ''}"${k === f ? ' class="on"' : ''}>${l}<i>${counts[k] ?? ''}</i></a>`).join('');
  const list = rows.map((r) => {
    const href = r.type === 'order' ? `/equipe/attente/${r.id}` : `/bon/${r.code}`;
    const chip = r.bookedFor && r.state === 'valid' ? `<span class="chip booked">réservé ${shortDay(r.bookedFor)}</span>` : `<span class="chip ${r.state}">${STATE[r.state]}</span>`;
    const names = r.to || r.from ? `${esc(r.to || '—')} <em>de ${esc(r.from || '—')}</em>` : `<em>pas encore vendu</em>`;
    const when = r.state === 'used' ? `utilisé ${court(r.usedAt)}` : r.state === 'waiting' ? `noté ${ago(r.at, now)}` : r.validUntil ? `jusqu’au ${court(r.validUntil)}` : '';
    return `<a class="r" href="${href}">${chip}<span class="who">${names}</span><span class="code">${r.code ? `<span class="scr">${esc(r.code)}</span><span class="prt">${esc(mask(r.code))}</span>` : 'pas de code'}</span><span class="what">${esc(r.value)}${r.soldBy ? ` · par ${esc(r.soldBy)}` : ''}</span><span class="when">${when}</span></a>`;
  }).join('');
  return layout(me, 'bons', 'Bons cadeaux', `${flash ? `<p class="flash">${flash}</p>` : ''}${bad ? `<p class="flash no">${esc(bad)}</p>` : ''}
<div class="desk"><section class="gen" id="nouveau"><div class="box"><h3>Nouveau bon cadeau</h3>
<div class="cardwrap"><canvas id="card" width="1200" height="1220"></canvas><span class="tag">aperçu en direct</span></div>
<div style="margin-top:16px">${genForm(form, ymd(now), once)}</div></div></section>
<section><h2 class="h2" style="margin-top:0">La liste</h2><div class="filters">${filt}</div>
<form class="search" method="get" action="/equipe/bons"><input type="hidden" name="f" value="${esc(f)}"><input name="q" value="${esc(q)}" placeholder="chercher un nom, un code, un e-mail…"><button class="btn small">Chercher</button></form>
<div class="rows">${list || '<p class="empty">Rien ici pour l’instant.</p>'}</div>
<p class="row-btns no-print"><button class="btn light small" onclick="print()">Imprimer la liste</button></p></section></div>`, { demo });
}

// ---------- one voucher (team view of /bon/<code>) ----------
export function voucherPage(me, { v, st, code, card, sessions, mail, flash = '', bad = '', party = false, now, demo, full = null, open = false }) {
  if (!v) return layout(me, 'bons', 'Code inconnu', `<div class="state unknown" style="margin-top:22px"><i>inconnu</i><b>${esc(code)}</b></div><p>Ce code n’existe pas chez nous. Vérifie les lettres, ou <a href="/equipe/bons">cherche dans la liste</a>.</p>`, { demo });
  const head = ({ valid: () => ['valable', 'On peut l’utiliser.'], used: () => ['déjà utilisé', `le ${jour(v.usedAt)} à ${heure(v.usedAt)}, par ${esc(v.usedBy)}`], expired: () => ['expiré', `depuis le ${jour(v.validUntil)}`],
    blocked: () => ['bloqué', esc(v.blockedWhy || 'par l’équipe')], unsold: () => ['en stock', 'Pas encore vendu.'] }[st] || (() => ['?', '']))();
  const facts = [
    ['Code', `<div class="code-big">${esc(v.code)}</div>`], ['Ce qu’on offre', esc(v.value)], ['Pour', esc(v.to || '—')], ['De la part de', esc(v.from || '—')],
    v.message ? ['Petit mot', esc(v.message)] : null,
    v.validUntil ? ['Valable jusqu’au', jour(v.validUntil)] : null,
    v.paidOn ? ['Payé', `${esc(PAYS[v.pay] || v.pay || '')} · ${esc(dayName(v.paidOn))}${v.payName ? ` · « ${esc(v.payName)} »` : ''}`] : null,
    v.soldBy ? ['Créé par', `${esc(v.soldBy)} · ${court(v.soldAt)}`] : null,
    v.email ? ['E-mail du client', esc(v.email)] : null,
    v.sentAt ? ['Envoyé', `${court(v.sentAt)} à ${esc(v.sentTo)} par ${esc(v.sentBy)}`] : null,
    v.bookedFor ? ['Réservé', `<b>${esc(dayName(v.bookedFor))}</b>${Number(v.bookedPeople) > 1 ? ` · ${esc(v.bookedPeople)} personnes` : ''}`] : null,
  ].filter(Boolean).map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join('');
  const hob = sessions.filter((x) => x.course === 'hobby');
  const opts = hob.map((x) => `<option value="${x.date}"${x.date === v.bookedFor ? ' selected' : ''}>${esc(dayName(x.date))} · ${x.taken}/${x.places}${x.taken >= x.places ? ' · COMPLET' : ''}</option>`).join('');
  const bookBox = st === 'valid' && v.kind === 'course' || st === 'valid' && v.offer === 'hobby' ? `<div class="box"><h3>${v.bookedFor ? 'Réservation' : 'Réserver un samedi'}</h3>
${full ? `<p class="flash no">Ce samedi est complet (${full.taken}/${full.places}). On l’ajoute quand même ?</p>` : ''}
<form method="post" action="/equipe"><input type="hidden" name="op" value="book"><input type="hidden" name="code" value="${esc(v.code)}">
${full ? `<input type="hidden" name="sure" value="1"><input type="hidden" name="date" value="${esc(full.date)}"><input type="hidden" name="people" value="${esc(full.people)}"><input type="hidden" name="name" value="${esc(full.name)}">` : `
<label class="field"><span>Samedi</span><select name="date" required>${opts}</select></label>
<div class="grid2"><label class="field"><span>Au nom de</span><input name="name" value="${esc(v.to || '')}" maxlength="80"></label>
<label class="field"><span>Personnes</span><input name="people" type="number" min="1" max="20" value="${esc(v.bookedPeople || 1)}"></label></div>`}
<button class="btn ${full ? 'red' : 'green'} wide">${full ? 'Oui, ajouter quand même' : v.bookedFor ? 'Changer de samedi' : 'Réserver'}</button></form>
${v.bookedFor && v.bookingId ? `<form method="post" action="/equipe" data-sure="Annuler la réservation du ${esc(dayName(v.bookedFor))} ?" style="margin-top:10px"><input type="hidden" name="op" value="unbook"><input type="hidden" name="id" value="${esc(v.bookingId)}"><input type="hidden" name="code" value="${esc(v.code)}"><button class="btn light small">Annuler la réservation</button></form>` : ''}</div>` : '';
  const useBox = st === 'valid' || st === 'expired' ? `<form method="post" action="/equipe" data-sure="Utiliser le bon ${esc(v.code)} maintenant ? Ce sera pour de bon."><input type="hidden" name="op" value="use"><input type="hidden" name="code" value="${esc(v.code)}"><button class="btn wide big">${st === 'expired' ? 'Utiliser quand même' : 'Utiliser ce bon'}</button></form>` : '';
  // one line under the state: what it is, for whom, booked when, until when (what the person at the counter asks)
  const names = [v.to ? 'pour ' + esc(v.to) : '', v.from ? 'de ' + esc(v.from) : ''].filter(Boolean).join(' · ');
  const who = [v.value ? `<b>${esc(v.value)}</b>` : '', names].filter(Boolean).join('<br>');
  const when = [v.bookedFor && st !== 'used' ? `<b>Réservé : ${esc(dayName(v.bookedFor))}</b>${Number(v.bookedPeople) > 1 ? ` · ${esc(v.bookedPeople)} personnes` : ''}` : '',
    v.validUntil && (st === 'valid' || st === 'expired') ? `jusqu’au ${jour(v.validUntil)}` : ''].filter(Boolean).join('<br>');
  const sum = who || when ? `<p class="scan-sum">${who}${who && when ? '<br>' : ''}${when}</p>` : '';
  const sellBox = st === 'unsold' && !v.claimedAt ? `<a class="btn green wide" href="/equipe/bons?code=${esc(v.code)}#nouveau">Vendre ce code (carte déjà imprimée)</a>
<p class="soft small">Sinon le générateur le prendra tout seul pour le prochain cours Hobby.</p>` : st === 'unsold' ? '<p class="soft small">Réservé pour une commande en attente de paiement.</p>' : '';
  const blockBox = ['valid', 'expired', 'unsold'].includes(st) ? `<details style="margin-top:14px"><summary>Bloquer ce code (perdu, vu par quelqu’un…)</summary>
<form method="post" action="/equipe" data-sure="Bloquer ${esc(v.code)} ? Il ne marchera plus jamais." style="margin-top:10px"><input type="hidden" name="op" value="block"><input type="hidden" name="code" value="${esc(v.code)}">
<label class="field"><span>Pourquoi ?</span><input name="why" maxlength="200" placeholder="perdu par le client"></label><button class="btn red small">Bloquer</button></form></details>` : '';
  const sendBox = st === 'valid' ? `<div class="box"><h3>Donner le bon au client</h3>
<div class="row-btns" style="margin-top:0"><button type="button" class="btn light small" data-dl="png">⬇ Image (PNG)</button><button type="button" class="btn light small" data-dl="pdf">⬇ PDF à imprimer</button></div>
<form id="send-form" style="margin-top:14px"><input type="hidden" name="op" value="send"><input type="hidden" name="code" value="${esc(v.code)}">
<label class="field"><span>Envoyer à</span><input type="email" name="to" required value="${esc(v.email || '')}" placeholder="e-mail du client"></label>
<div class="seg"><label><input type="radio" name="lang" value="fr"${v.lang !== 'en' ? ' checked' : ''}><span>Français</span></label><label><input type="radio" name="lang" value="en"${v.lang === 'en' ? ' checked' : ''}><span>English</span></label></div>
<button class="btn acid wide">Envoyer le bon par e-mail</button><p class="out" id="send-out"></p>
<p class="soft small">Il part de bons@cereallovers.lu avec l’image et le PDF ; si le client répond, ça arrive chez toi.${demo ? ' <b>Copie de test : il arrive chez Ivana.</b>' : ''}</p></form>
<details><summary>Ou l’envoyer depuis ta boîte : le texte à copier</summary><textarea class="mail" id="mailtext" readonly>${esc(mail)}</textarea><button type="button" class="btn light small" data-copy="mailtext">Copier le texte</button></details></div>` : '';
  return layout(me, 'bons', v.code, `${flash ? `<p class="flash">${flash}</p>` : ''}${bad ? `<p class="flash no">${esc(bad)}</p>` : ''}
<div class="vtop vcard"><div><div class="cardwrap"><canvas id="card" width="1200" height="1220"></canvas></div>
<script type="application/json" id="card-data">${json(card)}</script>
<p class="soft small no-print" style="margin-top:10px"><a href="/equipe/bons">← la liste</a></p></div>
<div><div class="state ${st}"><i>${head[0]}</i><b>${head[1]}</b>${st === 'used' && party ? '<span class="stamp-used">UTILISÉ</span>' : ''}</div>
${sum}${useBox}${sellBox}<details class="more"${open ? ' open' : ''}><summary>Plus d’options</summary>
${blockBox}<div class="box" style="margin-top:16px"><table class="facts">${facts}</table></div>${bookBox ? '<div style="margin-top:16px">' + bookBox + '</div>' : ''}${sendBox ? '<div style="margin-top:16px">' + sendBox + '</div>' : ''}</details></div></div>`, { party: party && st === 'valid', demo });
}

// ---------- waiting for payment ----------
export function orderPage(me, { o, now, bad = '', demo }) {
  if (!o) return layout(me, 'bons', 'Introuvable', '<p class="empty">Cette commande n’existe pas.</p>', { demo });
  const value = o.offer === 'hobby' ? `1 cours Hobby${THEMES[o.theme] ? ' · ' + THEMES[o.theme] : ''}` : o.offer === 'montant' ? `${o.amount} €` : o.other;
  const done = o.status !== 'waiting';
  return layout(me, 'bons', 'En attente', `${bad ? `<p class="flash no">${esc(bad)}</p>` : ''}
<div class="vtop"><div><div class="state waiting"><i>en attente</i><b>${done ? (o.status === 'paid' ? `payé → <a href="/bon/${esc(o.code)}">${esc(o.code)}</a>` : 'annulée') : 'Pas encore de code : on attend le paiement.'}</b></div>
<div class="box"><table class="facts"><tr><td>Ce qu’on offre</td><td>${esc(value)}</td></tr><tr><td>Pour</td><td>${esc(o.to || '—')}</td></tr><tr><td>De la part de</td><td>${esc(o.from || '—')}</td></tr>
${o.message ? `<tr><td>Petit mot</td><td>${esc(o.message)}</td></tr>` : ''}<tr><td>E-mail</td><td>${esc(o.email || '—')}</td></tr><tr><td>Noté par</td><td>${esc(o.createdBy)} · ${ago(Number(o.createdAt), now)}</td></tr></table></div></div>
<div>${done ? '' : `<div class="box"><h3>Le paiement est arrivé ?</h3><form method="post" action="/equipe"><input type="hidden" name="op" value="paid"><input type="hidden" name="id" value="${esc(o.id)}">
<div class="seg">${Object.entries(PAYS).map(([k, l]) => `<label><input type="radio" name="pay" value="${k}"${(o.pay || 'virement') === k ? ' checked' : ''}><span>${l}</span></label>`).join('')}</div>
<div class="grid2"><label class="field"><span>Date du paiement</span><input type="date" name="paidOn" max="${ymd(now)}" value="${ymd(now)}"></label>
<label class="field"><span>Nom sur le paiement</span><input name="payName" value="${esc(o.payName || '')}" maxlength="80"></label></div>
<label class="check"><input type="checkbox" name="seen" value="1" required> J’ai vu le paiement arriver</label>
<button class="btn acid wide">Créer le bon maintenant ✨</button></form></div>
<form method="post" action="/equipe" data-sure="Annuler cette commande ?" style="margin-top:14px"><input type="hidden" name="op" value="cancel"><input type="hidden" name="id" value="${esc(o.id)}"><button class="btn light small">Annuler la commande</button></form>`}</div></div>`, { demo });
}

// ---------- calendar ----------
export function calendarPage(me, { cal, now, demo }) {
  const by = Object.fromEntries(cal.map((x) => [x.date, x]));
  for (const x of cal) if (x.end && x.end !== x.date) by[x.end] = { ...x, second: true };
  const today = ymd(now);
  const [y0, m0] = today.split('-').map(Number);
  const months = [];
  for (let i = 0, y = y0, m = m0; i < 14 && (y < 2028); i++) {
    const first = new Date(Date.UTC(y, m - 1, 1)), n = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const lead = (first.getUTCDay() + 6) % 7;
    let cells = '<tr>' + '<td></td>'.repeat(lead);
    for (let d = 1; d <= n; d++) {
      const date = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`, s = by[date];
      if ((lead + d - 1) % 7 === 0 && d > 1) cells += '</tr><tr>';
      if (s && s.course === 'hobby') cells += `<td><a class="hobby${s.taken >= s.places ? ' full' : ''}" href="/equipe/jour/${date}">${d}<small>${s.taken}/${s.places}</small></a></td>`;
      else if (s && s.course === 'pro') cells += `<td><a class="pro" href="/equipe/jour/${s.date}" title="Pro, House of Training">${d}<small>Pro</small></a></td>`;
      else cells += `<td${date < today ? ' class="past"' : ''}><span>${d}</span></td>`;
    }
    cells += '</tr>';
    months.push(`<div class="month"><h3>${MONTHS[m - 1]} ${y}</h3><table><tr>${['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((x) => `<th>${x}</th>`).join('')}</tr>${cells}</table></div>`);
    m++; if (m > 12) { m = 1; y++; }
  }
  const hob = cal.filter((x) => x.course === 'hobby').slice(0, 4);
  const next = hob.map((x) => `<a class="tile rs" href="/equipe/jour/${x.date}"><b>${x.taken}/${x.places}</b><span>${esc(dayName(x.date))}</span><em>${esc(x.time)} · ${x.names.slice(0, 3).map(esc).join(', ') || 'personne encore'}${x.names.length > 3 ? '…' : ''}</em><div class="bar"><i style="width:${Math.min(100, Math.round(x.taken / x.places * 100))}%"></i></div></a>`).join('');
  return layout(me, 'cal', 'Calendrier', `<h1 class="hello">Le calendrier<small>Les dates viennent du site. Touche un samedi Hobby pour voir qui vient et ajouter quelqu’un.</small></h1>
<div class="legend"><span><i style="background:#ffd9db"></i>Hobby (places prises / places)</span><span><i style="background:var(--red)"></i>Hobby complet</span><span><i style="background:#d9ecc8;border-style:dashed"></i>Pro (réservé chez House of Training)</span></div>
<h2 class="h2">Les prochains samedis</h2><div class="next">${next || '<p class="empty">Pas de date à venir.</p>'}</div>
<div class="months">${months.join('')}</div>`, { demo });
}

export function dayPage(me, { s, day, full = null, bad = '', flash = '', demo }) {
  if (!s) return layout(me, 'cal', 'Pas de cours', '<p class="empty">Pas de cours ce jour-là.</p><p><a href="/equipe/calendrier">← le calendrier</a></p>', { demo });
  if (s.course !== 'hobby') return layout(me, 'cal', 'Pro', `<h1 class="hello">${esc(COURSE[s.course] || s.course)} · ${esc(dayName(s.date))}<small>${esc(s.time)}${s.end ? ` et le ${esc(dayName(s.end))}` : ''} · réservé et payé chez House of Training, pas ici.</small></h1><p><a href="/equipe/calendrier">← le calendrier</a></p>`, { demo });
  const list = day.list.map((b) => `<div class="b"><div><b>${esc(b.name)}</b>${Number(b.people) > 1 ? ` · ${esc(b.people)} pers.` : ''}${b.code ? ` · <a href="/bon/${esc(b.code)}">bon ${esc(b.code)}</a>` : ''}${b.note ? ` · <span class="soft">${esc(b.note)}</span>` : ''}<div class="soft small">ajouté par ${esc(b.by)}</div></div>
<form method="post" action="/equipe" data-sure="Retirer ${esc(b.name)} de ce samedi ?"><input type="hidden" name="op" value="unbook"><input type="hidden" name="id" value="${esc(b.id)}"><input type="hidden" name="date" value="${esc(s.date)}"><button class="btn light small">Retirer</button></form></div>`).join('');
  return layout(me, 'cal', dayName(s.date), `${flash ? `<p class="flash">${flash}</p>` : ''}${bad ? `<p class="flash no">${esc(bad)}</p>` : ''}
<h1 class="hello">Hobby · ${esc(dayName(s.date))}<small>${esc(s.time)} · atelier de Beggen</small></h1>
<div class="vtop"><div><div class="tiles" style="margin-top:6px"><div class="tile ${day.taken >= s.places ? 'rs' : 'g'}"><b>${day.taken}/${s.places}</b><span>${day.taken >= s.places ? 'complet' : `${s.places - day.taken} place${s.places - day.taken > 1 ? 's' : ''} libre${s.places - day.taken > 1 ? 's' : ''}`}</span></div></div>
<h2 class="h2">Qui vient</h2><div class="bk">${list || '<p class="empty">Personne encore.</p>'}</div>
<p style="margin-top:18px"><a href="/equipe/calendrier">← le calendrier</a></p></div>
<div><div class="box"><h3>Ajouter quelqu’un</h3>${full ? `<p class="flash no">C’est complet (${full.taken}/${full.places}). On ajoute quand même ?</p>` : ''}
<form method="post" action="/equipe"><input type="hidden" name="op" value="book"><input type="hidden" name="back" value="day"><input type="hidden" name="date" value="${esc(s.date)}">${full ? '<input type="hidden" name="sure" value="1">' : ''}
<label class="field"><span>Nom</span><input name="name" required maxlength="80" value="${esc(full ? full.name : '')}"></label>
<div class="grid2"><label class="field"><span>Personnes</span><input name="people" type="number" min="1" max="20" value="${esc(full ? full.people : 1)}"></label>
<label class="field"><span>Code du bon (si bon)</span><input name="code" maxlength="14" value="${esc(full ? full.code : '')}" placeholder="CL-XXXX-XXXX"></label></div>
<label class="field"><span>Note (téléphone, thème…)</span><input name="note" maxlength="200" value="${esc(full ? full.note : '')}"></label>
<button class="btn ${full ? 'red' : 'green'} wide">${full ? 'Oui, ajouter quand même' : 'Ajouter'}</button></form></div>
<div class="box"><h3>Places ce samedi</h3><form method="post" action="/equipe" class="search" style="margin:0"><input type="hidden" name="op" value="places"><input type="hidden" name="date" value="${esc(s.date)}">
<input name="n" type="number" min="1" max="60" value="${s.places}"><button class="btn small">Changer</button></form><p class="soft small">Par défaut ${DEFAULT_PLACES} places.</p></div></div></div>`, { demo });
}

// ---------- the team (admins) ----------
// when someone last got in, and a code they asked for but have not used since (Ivana, 16 Dec)
function seenLine(s, now) {
  const got = Number(s && s.in) || 0, asked = Number(s && s.asked) || 0;
  return `Dernière connexion : ${got ? ago(got, now) : 'jamais'}${asked > got ? ` · Code demandé : ${ago(asked, now)}` : ''}`;
}
export function teamPage(me, { list, seen = {}, now = Date.now(), bad = '', flash = '', demo }) {
  const out = (m) => `<form method="post" action="/equipe" data-sure="Déconnecter tous les téléphones de ${esc(m.name)} ? Il faudra se reconnecter avec un code."><input type="hidden" name="op" value="member-out"><input type="hidden" name="email" value="${esc(m.email)}"><button class="btn light small">Déconnecter partout</button></form>`;
  const rows = list.map((m) => `<div class="m"><span class="dot" style="background:${esc(m.color)}">${esc(m.name[0])}</span><div><b>${esc(m.name)}</b>${m.admin ? ' · <span class="chip waiting">admin</span>' : ''}<div class="soft small">${esc(m.email)}</div><div class="soft small seen">${seenLine(seen[m.email], now)}</div></div>
${m.email === me.email ? `<span class="soft small">c’est toi</span>${out(m)}` : `${out(m)}<form method="post" action="/equipe" data-sure="Retirer ${esc(m.name)} de l’espace équipe ? Son téléphone sera déconnecté."><input type="hidden" name="op" value="member-del"><input type="hidden" name="email" value="${esc(m.email)}"><button class="btn light small">Retirer</button></form>`}</div>`).join('');
  return layout(me, 'team', 'L’équipe', `${flash ? `<p class="flash">${flash}</p>` : ''}${bad ? `<p class="flash no">${esc(bad)}</p>` : ''}
<h1 class="hello">L’équipe<small>Qui peut entrer ici. Chacun se connecte avec son prénom et reçoit un code sur son adresse @cereallovers.lu.</small></h1>
<div class="vtop"><div class="box team">${rows}</div>
<div class="box"><h3>Ajouter quelqu’un</h3><form method="post" action="/equipe"><input type="hidden" name="op" value="member-add">
<label class="field"><span>Prénom</span><input name="name" required maxlength="30"></label>
<label class="field"><span>Adresse</span><input type="email" name="email" required placeholder="prenom@cereallovers.lu"></label>
<label class="check"><input type="checkbox" name="admin" value="1"> Admin (peut gérer l’équipe)</label><button class="btn wide">Ajouter</button></form></div></div>
<div class="box" style="margin-top:22px"><h3>Codes préparés à l’avance (stock)</h3><p class="soft small">Colle ici ta liste (le fichier CODES, un e-mail, un code par ligne…). Seuls les codes CL-XXXX-XXXX sont lus ; ceux déjà là sont ignorés. Ils entrent en stock « pas encore vendu ».</p>
<form method="post" action="/equipe"><input type="hidden" name="op" value="import"><label class="field"><span>Nom du lot</span><input name="batch" maxlength="40" placeholder="lot 1 · Noël 2026"></label>
<label class="field"><span>Les codes</span><textarea name="codes" rows="5" required autocomplete="off" spellcheck="false"></textarea></label><button class="btn wide">Mettre en stock</button></form></div>`, { demo });
}

export function deskError(me, msg) {
  return layout(me, '', 'Oups', `<p class="flash no">${esc(msg)}</p><p><a href="/equipe">← l’accueil</a></p>`);
}

// ---------- the email that goes with the voucher (step 2) ----------
export function voucherMail(v, lang, untilText) {
  const name = v.from || v.payName || '';
  if (lang === 'en') {
    const text = `Hello${name ? ' ' + name : ''},

Thank you, your payment has arrived and your gift voucher is now valid. Here it is, attached twice: as a picture, to pass on by phone, and as a PDF, to print and slip into a card.

What you are giving: ${v.value}
Your code: ${v.code}
Valid until: ${untilText}

A quick word about the code
The code is unique and works only once. Please keep it private, like cash: whoever has the code can book the course instead of the person you are giving it to. Don't post it anywhere, and share it only with them. When they book, we also check the name of the person who gave it.

Think you have lost it, or that someone else has seen it? Write to us quickly: we block that code and send you a new one.

To book
The person who receives the voucher chooses a Saturday on cereallovers.lu and gives us the code, with the name of the person who gave it to them.

Thank you for giving a moment, and see you soon at the atelier!

The Cereal Lovers team`;
    return { subject: 'Your Cereal Lovers gift voucher', text };
  }
  const text = `Bonjour${name ? ' ' + name : ''},

Merci, nous avons bien reçu votre paiement : votre bon cadeau est maintenant valable. Le voici, joint deux fois : en image, à transmettre par téléphone, et en PDF, à imprimer et à glisser dans une carte.

Ce que vous offrez : ${v.value}
Votre code : ${v.code}
Valable jusqu’au : ${untilText}

Un petit mot sur le code
Ce code est unique et ne sert qu’une seule fois. Gardez-le pour vous, comme de l’argent liquide : la personne qui a le code peut réserver le cours à la place de celle à qui vous l’offrez. Ne le publiez pas, et ne le donnez qu’à elle. À la réservation, nous vérifions aussi le nom de la personne qui l’a offert.

Vous pensez l’avoir perdu, ou quelqu’un d’autre l’a vu ? Écrivez-nous vite : nous bloquons ce code et vous en envoyons un nouveau.

Pour réserver
La personne qui reçoit le bon choisit un samedi sur cereallovers.lu et nous donne le code, avec le nom de la personne qui le lui a offert.

Merci d’offrir un moment, et à très vite à l’atelier !

L’équipe Cereal Lovers`;
  return { subject: 'Votre bon cadeau Cereal Lovers', text };
}
export function mailHtml(text) {
  const lines = esc(text).split('\n');
  const bold = /^(Ce que vous offrez|Votre code|Valable jusqu’au|What you are giving|Your code|Valid until) :?/;
  return `<div style="font:16px/1.55 Helvetica,Arial,sans-serif;color:#191919;max-width:560px">${lines.map((l) =>
    !l ? '<br>' : /^(Un petit mot sur le code|Pour réserver|A quick word about the code|To book)$/.test(l) ? `<p style="margin:14px 0 2px"><b>${l}</b></p>`
      : bold.test(l) ? `<p style="margin:2px 0">${l.replace(/^([^:]+:)/, '<b>$1</b>')}</p>` : `<p style="margin:0 0 6px">${l}</p>`).join('')}</div>`;
}
