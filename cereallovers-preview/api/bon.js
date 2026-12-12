// /bon, /bon/<code>, /bon/equipe (rewritten to /api/bon): the gift-voucher check behind the QR.
// The logic and the pages are in _lib/vouchers.js.
import { redisStore } from './_lib/store.js';
import { resendMailer } from './_lib/mail.js';
import { settings, handle, errorPage } from './_lib/vouchers.js';

function deps(env = process.env) {
  const store = redisStore(env);
  return { store, send: resendMailer(env, store), cfg: settings(env), now: Date.now() };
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
