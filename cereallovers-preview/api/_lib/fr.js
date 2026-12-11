// Small French helpers for the emails and the page.

const TZ = 'Europe/Luxembourg';

// "jeudi 10 décembre à 18 h 40"
export function quand(ms) {
  const d = new Date(Number(ms));
  const jour = new Intl.DateTimeFormat('fr-FR', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' }).format(d);
  const p = Object.fromEntries(new Intl.DateTimeFormat('fr-FR', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(d).map((x) => [x.type, x.value]));
  return jour + ' à ' + Number(p.hour) + '\u00a0h\u00a0' + p.minute;
}

// "18 h 40" and whether that day is today / yesterday, for the reminders
export function quandCourt(ms, now) {
  const day = (t) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(Number(t)));
  const p = Object.fromEntries(new Intl.DateTimeFormat('fr-FR', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date(Number(ms))).map((x) => [x.type, x.value]));
  const heure = Number(p.hour) + '\u00a0h\u00a0' + p.minute;
  if (day(ms) === day(now)) return "aujourd'hui à " + heure;
  if (day(ms) === day(Number(now) - 86400000)) return 'hier à ' + heure;
  return quand(ms);
}

// 26 heures, 3 jours, 12 minutes
export function duree(ms) {
  const m = Math.max(1, Math.round(ms / 60000));
  if (m < 60) return m + (m > 1 ? ' minutes' : ' minute');
  const h = Math.round(m / 60);
  if (h < 48) return h + (h > 1 ? ' heures' : ' heure');
  const j = Math.round(h / 24);
  return j + ' jours';
}

// The site is in English for now, so a request names the courses as the site shows them.
const COURS = {
  'HOBBY': 'atelier Hobby',
  'PROFESSIONAL': 'cours professionnel',
  'PROFESSIONNEL': 'cours professionnel',
  'PRIVATE & MASTER': 'cours Privé & Master',
  'PRIVÉ & MASTER': 'cours Privé & Master',
  'TEAM BUILDING': 'team building',
  'EVERYTHING': 'tous les cours',
  'TOUT': 'tous les cours',
};
export function cours(about) {
  const parts = String(about || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!parts.length) return 'tous les cours';
  return parts.map((p) => COURS[p.toUpperCase()] || p).join(', ');
}

// "SAT 9 JAN" -> "samedi 9 janvier", "MON 7–TUE 8 DEC" -> "lundi 7–mardi 8 décembre"
const JOURS = { SUN: 'dimanche', MON: 'lundi', TUE: 'mardi', WED: 'mercredi', THU: 'jeudi', FRI: 'vendredi', SAT: 'samedi',
  DIM: 'dimanche', LUN: 'lundi', MAR: 'mardi', MER: 'mercredi', JEU: 'jeudi', VEN: 'vendredi', SAM: 'samedi' };
const MOIS = { JAN: 'janvier', FEB: 'février', MAR: 'mars', APR: 'avril', MAY: 'mai', JUN: 'juin', JUL: 'juillet', AUG: 'août',
  SEP: 'septembre', OCT: 'octobre', NOV: 'novembre', DEC: 'décembre', JANV: 'janvier', 'FÉVR': 'février', MARS: 'mars',
  AVR: 'avril', MAI: 'mai', JUIN: 'juin', JUIL: 'juillet', 'AOÛT': 'août', SEPT: 'septembre', 'DÉC': 'décembre' };
export function session(s) {
  if (!s) return '';
  const words = String(s).toUpperCase().split(/(\s+|–|-)/);
  // a 3-letter word right after a number is a month (MAR = March); otherwise it is a weekday (MAR = mardi)
  return words.map((w, i) => {
    const prev = words.slice(0, i).reverse().find((x) => x.trim() && x !== '–' && x !== '-');
    if (prev && /^\d+$/.test(prev) && MOIS[w]) return MOIS[w];
    if (JOURS[w]) return JOURS[w];
    if (MOIS[w]) return MOIS[w];
    return w.toLowerCase();
  }).join('');
}

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// first name for a friendly subject line; falls back to the email
export function qui(lead) {
  return (lead.name || '').trim() || lead.email;
}

// is it quiet time in Luxembourg? QUIET_HOURS "21-8" means no reminders from 21:00 to 08:00
export function heureCalme(now, spec) {
  if (!spec) return false;
  const m = String(spec).match(/^(\d{1,2})-(\d{1,2})$/);
  if (!m) return false;
  const from = Number(m[1]), to = Number(m[2]);
  const h = Number(new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', hourCycle: 'h23' }).format(new Date(Number(now))));
  return from > to ? (h >= from || h < to) : (h >= from && h < to);
}

// French spacing: no line break before ? : ! ; » or after «
export function nb(s) {
  return String(s).replace(/ ([?:!;»])/g, '\u00a0$1').replace(/« /g, '«\u00a0');
}

// Monday 08:00 in Luxembourg and later that day: time for the weekly summary. Returns that Monday's date, or ''.
export function lundiMatin(now, fromHour = 8) {
  const d = new Date(Number(now));
  const wd = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, weekday: 'short' }).format(d);
  const h = Number(new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', hourCycle: 'h23' }).format(d));
  if (wd !== 'Mon' || h < fromHour) return '';
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

// "lundi 7 décembre"
export function jour(ms) {
  return new Intl.DateTimeFormat('fr-FR', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(Number(ms)));
}
