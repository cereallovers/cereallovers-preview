// /bon, /bon/<code> (rewritten to /api/bon): the gift-voucher check behind the QR.
// Anyone sees whether a voucher is valid (_lib/vouchers.js); a logged-in team phone gets the
// team desk's view of it, with the buttons (_lib/deskroutes.js).
import { redisStore } from './_lib/store.js';
import { resendMailer } from './_lib/mail.js';
import { settings, handle, errorPage } from './_lib/vouchers.js';
import { guardMail } from './_lib/team.js';
import { handleDesk, voucherView } from './_lib/deskroutes.js';

function deps(env = process.env) {
  const store = redisStore(env), cfg = settings(env);
  const d = { store, send: guardMail(resendMailer(env, store), cfg), cfg, now: Date.now() };
  d.desk = (request) => handleDesk(request, d);
  d.deskVoucher = (me, code, q) => voucherView(d, me, code, q);
  return d;
}

async function run(request) {
  try {
    return await handle(request, deps());
  } catch (e) {
    console.error('bon:', e && e.message);
    return new Response(errorPage('Petit souci technique. Réessayez dans un instant.'), {
      status: 500, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
  }
}
export const GET = run;
export const POST = run;
