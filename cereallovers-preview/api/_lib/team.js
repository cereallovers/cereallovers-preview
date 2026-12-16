// Who is on the team desk, and how they get in: type your first name, a 6-digit code goes to your
// @cereallovers.lu address. The list lives in storage (hash "team"), seeded once from the settings
// (VOUCHER_TEAM on production), so an admin can add Josy or take someone off without a deploy.
// guardMail: on a preview, every email goes to Ivana only (marked with who it was meant for),
// except a team member's login code, which goes to their own @cereallovers.lu inbox (team test week).
import crypto from 'node:crypto';
import { nameOf, saveLoginCode } from './vouchers.js';

export const TEST_INBOX = 'ivana.thill@cereallovers.lu';
export const TEAM_DOOR = 'https://www.cereallovers.lu/equipe';
const COLORS = ['#f05158', '#7eb24f', '#5fc5bf', '#b87490', '#ffb000', '#001ffc', '#ef3936'];
const MIN = 6e4;

// "  Laurà " -> "laura"
export const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();

export async function roster(store, cfg) {
  let raw = await store.hgetall('team');
  if (!Object.keys(raw).length) {
    const seed = {};
    cfg.team.forEach((email, i) => {
      seed[email] = JSON.stringify({ name: nameOf(email), admin: cfg.admins.includes(email), color: COLORS[i % COLORS.length], at: i });
    });
    if (Object.keys(seed).length) await store.hset('team', seed);
    raw = seed;
  }
  const list = Object.entries(raw)
    .map(([email, j]) => { try { return { email, ...JSON.parse(j) }; } catch { return null; } })
    .filter(Boolean)
    .sort((a, b) => (a.at ?? 0) - (b.at ?? 0));
  // a list saved before hello@ had a name ("hello@") gets its name now: Raoul
  for (const m of list) {
    if (m.name === m.email.split('@')[0] + '@' && nameOf(m.email) !== m.name) {
      m.name = nameOf(m.email);
      const { email, ...rest } = m;
      await store.hset('team', { [email]: JSON.stringify(rest) });
    }
  }
  return list;
}

// letters apart, a swap of two neighbours counting as one ("Raul" → Raoul, "Joradn" → Jordan)
function apart(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
  }
  return d[a.length][b.length];
}
// first name ("Laura Lefevre" counts as Laura), or the first name in the address ("Jocelyne" finds
// Josy, "hello" finds Raoul), or the whole address; then a one-letter slip if only one person fits.
// Safe to be forgiving: the code only ever goes to that person's own inbox. (Ivana, 16 Dec)
export function findByName(list, typed) {
  const raw = fold(typed);
  if (raw.includes('@')) return list.find((m) => m.email === raw) || null;
  const first = raw.split(/\s+/)[0].replace(/@$/, '');
  if (first.length < 2) return null;
  const keys = (m) => [fold(m.name).replace(/@$/, ''), fold(m.email.split('@')[0].split('.')[0])];
  const exact = list.find((m) => keys(m)[0] === first) || list.find((m) => keys(m)[1] === first);
  if (exact || first.length < 4) return exact || null;
  const near = list.filter((m) => keys(m).some((k) => k.length >= 4 && apart(k, first) === 1));
  return near.length === 1 ? near[0] : null;
}

export async function addMember(store, cfg, { name, email, admin = false }, now = Date.now()) {
  name = String(name || '').trim().slice(0, 30);
  email = String(email || '').trim().toLowerCase();
  if (!name || !/^[a-z0-9._-]+@cereallovers\.lu$/.test(email)) return { ok: false, why: 'bad' };
  const list = await roster(store, cfg);
  if (list.some((m) => m.email !== email && fold(m.name) === fold(name))) return { ok: false, why: 'name' };
  const old = list.find((m) => m.email === email);
  if (old && old.admin && !admin && list.filter((m) => m.admin).length < 2) return { ok: false, why: 'last-admin' };
  const at = old ? old.at : Math.max(-1, ...list.map((m) => m.at ?? 0)) + 1;
  const color = old ? old.color : COLORS[list.length % COLORS.length];
  const since = old ? old.since || 0 : now;            // new or added again: older phones stay out
  await store.hset('team', { [email]: JSON.stringify({ name, admin: Boolean(admin), color, at, since }) });
  return { ok: true };
}

export async function removeMember(store, cfg, email) {
  email = String(email || '').trim().toLowerCase();
  const list = await roster(store, cfg);
  const m = list.find((x) => x.email === email);
  if (!m) return { ok: false, why: 'none' };
  if (m.admin && list.filter((x) => x.admin).length < 2) return { ok: false, why: 'last-admin' };
  await store.hdel('team', email);
  return { ok: true };
}

// a lost phone: every session of this person made before now stops working
export async function logoutEverywhere(store, cfg, email, now) {
  const m = (await roster(store, cfg)).find((x) => x.email === String(email || '').trim().toLowerCase());
  if (!m) return { ok: false, why: 'none' };
  const { email: _e, ...rest } = m;
  await store.hset('team', { [m.email]: JSON.stringify({ ...rest, since: now }) });
  return { ok: true };
}

// on a preview nothing leaves the building: everything lands in Ivana's inbox, except a login code
// for one team member, which goes to that person's own work address so the team can test
const TEAM_ADDRESS = /^[a-z0-9._-]+@cereallovers\.lu$/;
export function guardMail(send, cfg) {
  if (cfg.live) return send;
  return (msg) => {
    const to = (Array.isArray(msg.to) ? msg.to : String(msg.to || '').split(',')).map((s) => s.trim()).filter(Boolean);
    const { cc, bcc, kind, ...rest } = msg;
    if (kind === 'login' && to.length === 1 && TEAM_ADDRESS.test(to[0].toLowerCase())) return send({ ...rest, to: to[0] });
    return send({ ...rest, to: TEST_INBOX, subject: `[TEST → ${to.join(', ')}] ${msg.subject || ''}` });
  };
}

const mac = (data, secret) => crypto.createHmac('sha256', secret).update(data).digest('base64url');

export async function requestLoginByName({ store, send, cfg, now, name, ip }) {
  const list = await roster(store, cfg);
  const member = findByName(list, name);
  if (!member || !cfg.secret) return { ok: true, sent: false };
  const email = member.email;
  if ((await store.incrWindow('rl:mail:' + email, 3600)) > 5) return { ok: true, sent: false, limited: true };
  if (ip && (await store.incrWindow('rl:mailip:' + ip, 3600)) > 10) return { ok: true, sent: false, limited: true };
  const code = String(crypto.randomInt(0, 1e6)).padStart(6, '0');
  await saveLoginCode(store, cfg, email, code, now);
  // the button in the e-mail: our own address (during the test week www.cereallovers.lu/equipe forwards
  // to the test copy), the name, and the code after "#" so the page fills it in (Ivana, 16 Dec: no
  // vercel.app links for the team). The part after "#" never reaches a server log.
  let link = TEAM_DOOR + '?pour=' + encodeURIComponent(member.name);
  // the Vercel bypass only ever goes to Ivana's own inbox, never to the rest of the team
  if (cfg.bypass && email === TEST_INBOX) link += '&x-vercel-protection-bypass=' + cfg.bypass + '&x-vercel-set-bypass-cookie=true';
  link += '#c=' + code;
  const m = loginMail(member.name, code, link);
  await send({ from: cfg.from, to: email, subject: m.subject, html: m.html, text: m.text, kind: 'login' });
  await store.hset('seen:' + email, { asked: now });                     // shown on the team page
  return { ok: true, sent: true, member, code };       // code returned for the tests only
}

// for people who are not at ease with phones: one big button that opens the page with the code
// already in the box; the code itself below, for anyone who prefers to type it
function loginMail(name, code, link) {
  const c = code.slice(0, 3) + ' ' + code.slice(3);
  return {
    subject: `${c} · ton code pour l'espace équipe`,
    text: `Salut ${name} !\n\nPour entrer, ouvre ce lien :\n${link}\n\nOu tape ce code : ${c}\nIl marche 15 minutes.\n\nCe n'est pas toi ? Ignore ce message.`,
    html: `<div style="font:17px/1.5 Helvetica,Arial,sans-serif;color:#000;max-width:440px">
<p style="font-size:22px;margin:0 0 16px">Salut ${name} ☕</p>
<p style="margin:0 0 22px"><a href="${link}" style="display:inline-block;background:#000;color:#fff;font:700 20px/1 Helvetica,Arial,sans-serif;padding:18px 26px;border-radius:30px;text-decoration:none">Entrer dans l’espace équipe</a></p>
<p style="margin:0 0 8px;color:#555;font-size:15px">Ou tape ce code :</p>
<p style="font:700 34px/1 Helvetica,Arial,sans-serif;letter-spacing:.12em;background:#e8ff3a;display:inline-block;padding:12px 16px;border-radius:14px;margin:0">${c}</p>
<p style="color:#555;font-size:15px">Il marche 15 minutes.</p>
<p style="color:#999;font-size:13px">Ce n'est pas toi ? Ignore ce message, rien ne se passe.</p></div>`,
  };
}
