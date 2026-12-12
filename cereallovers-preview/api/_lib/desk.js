// The team desk's logic: the voucher generator (a code only once the payment is seen), the list
// beside it, the 2027 course calendar with places, and bookings (a voucher onto a Saturday).
// Same storage as the scan page (_lib/vouchers.js): hash v:<CODE>, zset "vouchers"; plus
// o:<id> / zset "orders" (waiting for payment, no code yet), b:<id> / zset bk:<date> (bookings),
// hash "places" (date -> number of places).
import crypto from 'node:crypto';
import { getVoucher, listVouchers, newCode, normalize, state, endOfDay, ymd } from './vouchers.js';
import { fold } from './team.js';

export const DEFAULT_PLACES = 8;
export const OFFERS = {
  hobby: { fr: 'Cours Hobby (175 €)', en: 'Hobby course (175 €)' },
  montant: { fr: 'Un montant', en: 'An amount' },
  autre: { fr: 'Autre (à écrire)', en: 'Other (free text)' },
};
export const THEMES = { latte: 'latte art', espresso: 'espresso', choix: '' };
export const PAYS = { comptoir: 'au comptoir', wero: 'Wero', virement: 'virement' };
const cap = (s, n) => String(s ?? '').trim().slice(0, n);
const id6 = (p) => p + Array.from({ length: 6 }, () => '23456789ABCDEFGHJKMNPQRSTUVWXYZ'[crypto.randomInt(31)]).join('');

export function valueText(o, lang = 'fr') {
  if (o.offer === 'hobby') { const th = THEMES[o.theme] || ''; return (lang === 'en' ? '1 Hobby course' : '1 cours Hobby') + (th ? ' · ' + th : ''); }
  if (o.offer === 'montant') return `${Number(o.amount)} €`;
  return cap(o.other, 60);
}
// 'YYYY-MM-DD' + one year (29 Feb -> 28 Feb)
export function plusYear(s) {
  const [y, m, d] = s.split('-').map(Number);
  return `${y + 1}-${String(m).padStart(2, '0')}-${String(m === 2 && d === 29 ? 28 : d).padStart(2, '0')}`;
}

// the form, cleaned; { why } when it makes no sense
function clean(f, now) {
  const offer = String(f.offer || '');
  if (!OFFERS[offer]) return { why: 'offer' };
  const o = {
    offer, theme: THEMES[f.theme] !== undefined ? f.theme : 'choix', amount: '', other: cap(f.other, 60),
    from: cap(f.from, 80), to: cap(f.to, 80), message: cap(f.message, 300).replace(/\r/g, ''),
    lang: f.lang === 'en' ? 'en' : 'fr', email: cap(f.email, 120).toLowerCase(),
  };
  if (!o.from && !o.to) return { why: 'names' };
  if (offer === 'montant') {
    const n = Math.round(Number(String(f.amount || '').replace(',', '.')));
    if (!(n >= 5 && n <= 2000)) return { why: 'amount' };
    o.amount = String(n);
  }
  if (offer === 'autre' && !o.other) return { why: 'other' };
  if (o.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(o.email)) return { why: 'email' };
  return o;
}
function payment(f, now) {
  const paidOn = /^\d{4}-\d{2}-\d{2}$/.test(String(f.paidOn || '')) ? f.paidOn : ymd(now);
  if (paidOn > ymd(now) || paidOn < '2025-01-01') return { why: 'date' };
  return { pay: PAYS[f.pay] ? f.pay : 'comptoir', paidOn, payName: cap(f.payName, 80) };
}

async function log(d, who, op, code, extra = '') {
  await d.store.lpush('vlog', JSON.stringify({ at: d.now, who, op, code, extra }));
}

// the oldest code made in advance (batch stock) that nobody has taken yet; HSETNX so two phones never get the same one
export async function takeStock(d) {
  for (const v of await listVouchers(d.store)) {
    if (v.status !== 'unsold' || v.claimedAt || v.usedAt || v.blockedAt || v.kind !== 'course') continue;
    if (await d.store.hsetnx('v:' + v.code, 'claimedAt', d.now)) return v.code;
  }
  return '';
}

// printed: a stock code already claimed for this sale (a card printed in advance, like voucher 01)
async function issue(d, o, p, me, orderId = '', printed = '') {
  let code = printed || (o.offer === 'hobby' ? await takeStock(d) : '');
  if (!code) {
    do { code = newCode(); } while (!(await d.store.hsetnx('v:' + code, 'code', code)));
    await d.store.zadd('vouchers', d.now, code);
    await d.store.hset('v:' + code, { createdAt: d.now, createdBy: me.name, kind: o.offer === 'hobby' ? 'course' : o.offer });
  }
  await d.store.hset('v:' + code, {
    code, status: 'valid', offer: o.offer, theme: o.theme, value: valueText(o, o.lang), from: o.from, to: o.to,
    message: o.message, lang: o.lang, email: o.email, pay: p.pay, paidOn: p.paidOn, payName: p.payName,
    soldAt: d.now, soldBy: me.name, activatedBy: me.name, validUntil: endOfDay(plusYear(p.paidOn)), orderId,
  });
  await d.store.hsetnx('v:' + code, 'activatedAt', d.now);
  await log(d, me.name, 'sell', code, valueText(o, 'fr'));
  return getVoucher(d.store, code);
}

// f.once: a fresh token in each generator form, so a double tap makes one voucher, not two
// f.code: a stock code printed in advance; it is claimed now, so the generator never gives it to someone else
export async function createOrder(d, f, me) {
  const o = clean(f, d.now);
  if (o.why) return { ok: false, why: o.why };
  let p = null;
  if (f.seen === '1') { p = payment(f, d.now); if (p.why) return { ok: false, why: p.why }; }
  const once = /^[A-Za-z0-9]{16,40}$/.test(String(f.once || '')) ? 'once:' + f.once : '';
  if (once) {
    if (!(await d.store.hsetnx(once, 'r', 'busy'))) {
      const r = (await d.store.hgetall(once)).r || '';
      if (r.startsWith('v:')) return { ok: true, again: true, voucher: await getVoucher(d.store, r.slice(2)) };
      if (r.startsWith('o:')) return { ok: true, again: true, order: await d.store.hgetall(r) };
      return { ok: true, again: true };
    }
    await d.store.expire(once, 86400);
  }
  let printed = '';
  if (f.code) {
    printed = normalize(f.code);
    const v = printed ? await getVoucher(d.store, printed) : null;
    if (!v || v.status !== 'unsold' || v.usedAt || v.blockedAt || !(await d.store.hsetnx('v:' + printed, 'claimedAt', d.now))) {
      if (once) await d.store.hdel(once, 'r');
      return { ok: false, why: 'taken' };
    }
  }
  if (p) {
    const v = await issue(d, o, p, me, '', printed);
    if (once) await d.store.hset(once, { r: 'v:' + v.code });
    return { ok: true, voucher: v };
  }
  let id;
  do { id = id6('A'); } while (!(await d.store.hsetnx('o:' + id, 'id', id)));
  await d.store.hset('o:' + id, { ...o, status: 'waiting', createdAt: d.now, createdBy: me.name, payName: cap(f.payName, 80), pay: PAYS[f.pay] ? f.pay : '', reserved: printed });
  await d.store.zadd('orders', d.now, id);
  if (once) await d.store.hset(once, { r: 'o:' + id });
  await log(d, me.name, 'order', printed, id);
  return { ok: true, order: await d.store.hgetall('o:' + id) };
}

export async function getOrder(d, id) {
  if (!/^A[0-9A-Z]{6}$/.test(String(id))) return null;
  const o = await d.store.hgetall('o:' + id);
  return o.id ? o : null;
}

export async function markPaid(d, id, f, me) {
  const o = await getOrder(d, id);
  if (!o || o.status !== 'waiting') return { ok: false, why: o ? o.status : 'none' };
  if (f.seen !== '1') return { ok: false, why: 'seen' };
  const p = payment(f, d.now);
  if (p.why) return { ok: false, why: p.why };
  if (!(await d.store.hsetnx('o:' + id, 'paidAt', d.now))) return { ok: false, why: 'paid' };
  const v = await issue(d, o, { ...p, payName: p.payName || o.payName }, me, id, o.reserved || '');
  await d.store.hset('o:' + id, { status: 'paid', code: v.code });
  return { ok: true, voucher: v };
}

export async function cancelOrder(d, id, me) {
  const o = await getOrder(d, id);
  if (!o || o.status !== 'waiting') return { ok: false };
  await d.store.hset('o:' + id, { status: 'cancelled', cancelledAt: d.now, cancelledBy: me.name });
  if (o.reserved) {                                     // its printed code goes back to the stock
    const v = await getVoucher(d.store, o.reserved);
    if (v && v.status === 'unsold') await d.store.hdel('v:' + o.reserved, 'claimedAt');
  }
  await log(d, me.name, 'cancel', '', id);
  return { ok: true };
}

// the list beside the generator
export async function register(d, { f = 'all', q = '' } = {}) {
  const rows = [];
  for (const v of await listVouchers(d.store)) {
    const st = state(v, d.now);
    if (st === 'unsold' && (v.claimedAt || f !== 'stock')) continue;
    rows.push({ type: 'voucher', code: v.code, to: v.to || '', from: v.from || '', value: v.value || '', state: st,
      at: Number(v.soldAt || v.createdAt || 0), validUntil: Number(v.validUntil || 0), usedAt: Number(v.usedAt || 0),
      usedBy: v.usedBy || '', soldBy: v.soldBy || '', bookedFor: v.bookedFor || '', email: v.email || '', payName: v.payName || '', sentAt: Number(v.sentAt || 0) });
  }
  const ids = await d.store.zrange('orders');
  for (const o of await d.store.hgetallMany(ids.map((x) => 'o:' + x))) {
    if (o.status !== 'waiting') continue;
    rows.push({ type: 'order', id: o.id, code: o.reserved || '', to: o.to || '', from: o.from || '', value: valueText(o, 'fr'), state: 'waiting',
      at: Number(o.createdAt || 0), soldBy: o.createdBy || '', email: o.email || '', payName: o.payName || '' });
  }
  const want = { all: null, waiting: ['waiting'], valid: ['valid'], used: ['used'], expired: ['expired', 'blocked'], stock: ['unsold'] }[f] ?? null;
  const needle = fold(q);
  return rows
    .filter((r) => !want || want.includes(r.state))
    .filter((r) => !needle || [r.to, r.from, r.payName, r.email, r.code, r.id].some((x) => fold(x).includes(needle)))
    .sort((a, b) => b.at - a.at);
}

export async function stats(d) {
  const s = { waiting: 0, valid: 0, used: 0, stock: 0, expired: 0, soon: 0, week: 0, booked: 0 };
  const all = await register(d, {});
  const stock = await register(d, { f: 'stock' });
  for (const r of all) {
    if (r.state === 'waiting') s.waiting++;
    if (r.state === 'valid') { s.valid++; if (r.validUntil - d.now < 30 * 864e5) s.soon++; if (r.bookedFor) s.booked++; }
    if (r.state === 'used') s.used++;
    if (r.state === 'expired' || r.state === 'blocked') s.expired++;
    if (r.type === 'voucher' && d.now - r.at < 7 * 864e5) s.week++;
  }
  s.stock = stock.length;
  return s;
}

// ---------- calendar and bookings ----------
export async function setPlaces(d, date, n) {
  n = Math.round(Number(n));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !(n >= 1 && n <= 60)) return { ok: false };
  await d.store.hset('places', { [date]: n });
  return { ok: true };
}

export async function bookingsOn(d, date) {
  const ids = await d.store.zrange('bk:' + date);
  const list = (await d.store.hgetallMany(ids.map((x) => 'b:' + x))).filter((b) => b.id && b.status === 'ok');
  return { date, list, taken: list.reduce((n, b) => n + (Number(b.people) || 1), 0) };
}

// course dates from today on (the course file), Hobby with its places and how many are taken
export async function calendar(d, courses) {
  const today = ymd(d.now);
  const places = await d.store.hgetall('places');
  const out = [];
  for (const s of (courses.sessions || []).filter((x) => x.start >= today).sort((a, b) => a.start.localeCompare(b.start))) {
    const hobby = s.course === 'hobby';
    const day = hobby ? await bookingsOn(d, s.start) : { taken: 0, list: [] };
    out.push({ date: s.start, end: s.end || '', course: s.course, time: s.time || '', closed: Boolean(s.closed),
      places: hobby ? Number(places[s.start]) || DEFAULT_PLACES : 0, taken: day.taken, names: day.list.map((b) => b.name) });
  }
  return out;
}

export async function book(d, courses, f, me) {
  const date = String(f.date || '');
  const ok = (courses.sessions || []).some((s) => s.course === 'hobby' && s.start === date) && date >= ymd(d.now);
  if (!ok) return { ok: false, why: 'date' };
  const people = Math.max(1, Math.min(20, Math.round(Number(f.people) || 1)));
  let v = null;
  if (f.code) {
    v = await getVoucher(d.store, String(f.code));
    if (!v || state(v, d.now) !== 'valid') return { ok: false, why: 'voucher' };
  }
  const name = cap(f.name, 80) || (v && v.to) || '';
  if (!name) return { ok: false, why: 'name' };
  const day = await bookingsOn(d, date);
  const already = v && v.bookingId ? day.list.find((b) => b.id === v.bookingId) : null;
  const taken = day.taken - (already ? Number(already.people) || 1 : 0);
  const places = Number((await d.store.hgetall('places'))[date]) || DEFAULT_PLACES;
  if (taken + people > places && f.sure !== '1') return { ok: false, why: 'full', taken, places };
  if (v && v.bookingId) await unbook(d, v.bookingId, me, true);
  let id;
  do { id = id6('B'); } while (!(await d.store.hsetnx('b:' + id, 'id', id)));
  await d.store.hset('b:' + id, { date, name, people, code: v ? v.code : '', note: cap(f.note, 200), phone: cap(f.phone, 40), status: 'ok', at: d.now, by: me.name });
  await d.store.zadd('bk:' + date, d.now, id);
  if (v) await d.store.hset('v:' + v.code, { bookedFor: date, bookingId: id, bookedPeople: people });
  await log(d, me.name, 'book', v ? v.code : '', date + ' · ' + name);
  return { ok: true, id, full: taken + people >= places };
}

export async function unbook(d, id, me, quiet = false) {
  const b = await d.store.hgetall('b:' + id);
  if (!b.id || b.status !== 'ok') return { ok: false };
  await d.store.hset('b:' + id, { status: 'cancelled', cancelledAt: d.now, cancelledBy: me.name });
  await d.store.zrem('bk:' + b.date, id);
  if (b.code) {
    const v = await getVoucher(d.store, b.code);
    if (v && v.bookingId === id) await d.store.hset('v:' + b.code, { bookedFor: '', bookingId: '', bookedPeople: '' });
  }
  if (!quiet) await log(d, me.name, 'unbook', b.code || '', b.date + ' · ' + b.name);
  return { ok: true, date: b.date };
}
