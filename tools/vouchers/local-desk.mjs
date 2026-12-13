// A local copy of the team desk for looking at it: storage in memory, made-up data, no real mail.
// Run: node tools/vouchers/local-desk.mjs  → http://localhost:8787/equipe
// Login codes are printed here and shown at /__mail (local only); sent voucher files go to the temp folder.
import http from 'node:http';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { memoryStore } from '../../cereallovers-preview/api/_lib/store.js';
import * as V from '../../cereallovers-preview/api/_lib/vouchers.js';
import * as D from '../../cereallovers-preview/api/_lib/desk.js';
import { handleDesk, voucherView, loadCourses } from '../../cereallovers-preview/api/_lib/deskroutes.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../cereallovers-preview');
const PORT = Number(process.env.PORT || 8787);
const store = memoryStore(), mail = [];
const cfg = V.settings({ VERCEL_ENV: 'preview', LEAD_SECRET: 'local-only', PUBLIC_BASE_URL: 'http://localhost:' + PORT });
const OUTBOX = path.join(os.tmpdir(), 'cl-desk-mail');   // attachments of 'sent' vouchers land here
const d = { store, cfg, now: Date.now(), send: async (m) => {
  for (const a of m.attachments || []) { await mkdir(OUTBOX, { recursive: true }); await writeFile(path.join(OUTBOX, a.filename), Buffer.from(a.content, 'base64')); }
  mail.unshift({ at: new Date().toISOString(), ...m, attachments: (m.attachments || []).map((a) => a.filename) }); console.log('[mail]', m.to, '·', m.subject); return { id: 'local' }; } };
d.desk = (req) => handleDesk(req, d);
d.deskVoucher = (me, code, q) => voucherView(d, me, code, q);

// made-up data (never real codes)
async function seed() {
  const by = { name: 'Laura', email: 'laura.lefevre@cereallovers.lu' };
  await V.importCodes({ ...d, codes: ['CL-TEST-2222', 'CL-TEST-3333', 'CL-TEST-4444', 'CL-TEST-5555', 'CL-TEST-6666'].map((c) => c.replace('TEST', 'T3ST')), value: '1 cours barista Hobby · 175 €', kind: 'course', batch: 'test', by: 'test' });
  const mk = (f, who = by) => D.createOrder(d, { lang: 'fr', pay: 'virement', paidOn: new Date(d.now - 2 * 864e5).toISOString().slice(0, 10), seen: '1', ...f }, who);
  const a = await mk({ offer: 'hobby', theme: 'latte', to: 'Marie', from: 'Tom', message: 'pour ton premier cœur en latte art.\njoyeux Noël ! T.', email: 'tom@example.com', payName: 'T. Muller' });
  await mk({ offer: 'montant', amount: '50', to: 'Sophie', from: 'Julien', message: 'pour tes cafés du samedi matin', pay: 'comptoir' }, { name: 'Jordan', email: 'jordan.pompey@cereallovers.lu' });
  const c = await mk({ offer: 'hobby', theme: 'espresso', to: 'Paul', from: 'Anne', lang: 'en', message: 'happy birthday, barista!' });
  await D.createOrder(d, { offer: 'hobby', to: 'Zoé', from: 'Hugo', email: 'hugo@example.com', pay: 'virement' }, by);
  const courses = loadCourses();
  await D.book(d, courses, { date: '2027-01-09', name: 'Marie', code: a.voucher.code }, by);
  await D.book(d, courses, { date: '2027-01-09', name: 'Luc et Emma', people: '2', note: 'thème espresso' }, by);
  await D.book(d, courses, { date: '2026-12-19', name: 'Paul', code: c.voucher.code }, by);
  await V.useVoucher({ ...d, code: (await mk({ offer: 'hobby', to: 'Nina', from: 'Max' })).voucher.code, by: 'Josy' });
}

const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webp': 'image/webp', '.json': 'application/json', '.html': 'text/html' };
http.createServer(async (req, res) => {
  try {
    d.now = Date.now();
    const url = new URL(req.url, 'http://localhost:' + PORT);
    if (url.pathname === '/__mail') { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify(mail.slice(0, 10), null, 1)); }
    if (url.pathname === '/equipe' || url.pathname.startsWith('/equipe/') || url.pathname === '/bon' || url.pathname.startsWith('/bon/')) {
      const body = req.method === 'POST' ? await new Promise((ok) => { const c = []; req.on('data', (x) => c.push(x)); req.on('end', () => ok(Buffer.concat(c))); }) : undefined;
      const headers = new Headers(); for (const [k, v] of Object.entries(req.headers)) headers.set(k, Array.isArray(v) ? v.join(',') : v);
      const request = new Request(url, { method: req.method, headers, body });
      const r = url.pathname.startsWith('/bon') ? await V.handle(request, d) : await handleDesk(request, d);
      const h = Object.fromEntries(r.headers);
      delete h['set-cookie'];
      const sc = r.headers.getSetCookie().map((c) => c.replace('; Secure', ''));   // plain http on this machine
      if (sc.length) h['set-cookie'] = sc;
      res.writeHead(r.status, h);
      return res.end(Buffer.from(await r.arrayBuffer()));
    }
    const file = path.join(ROOT, path.normalize(url.pathname === '/' ? '/index.html' : url.pathname));
    if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
    const data = await readFile(file);
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  } catch (e) {
    res.writeHead(e.code === 'ENOENT' ? 404 : 500, { 'Content-Type': 'text/plain' });
    res.end(String(e.code === 'ENOENT' ? 'not found' : e.stack));
  }
}).listen(PORT, async () => { await seed(); console.log('team desk (local, made-up data): http://localhost:' + PORT + '/equipe'); });
