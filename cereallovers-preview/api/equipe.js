// /equipe (rewritten to /api/equipe): the team desk. Log in with your first name, make vouchers
// once the payment is seen, the list beside it, the 2027 calendar and bookings.
import { redisStore } from './_lib/store.js';
import { resendMailer } from './_lib/mail.js';
import { settings } from './_lib/vouchers.js';
import { guardMail } from './_lib/team.js';
import { handleDesk } from './_lib/deskroutes.js';
import { deskError } from './_lib/deskpages.js';

async function run(request) {
  try {
    const env = process.env, store = redisStore(env), cfg = settings(env);
    return await handleDesk(request, { store, send: guardMail(resendMailer(env, store), cfg), cfg, now: Date.now() });
  } catch (e) {
    console.error('equipe:', e && e.message);
    return new Response(deskError(null, 'Petit souci technique. Réessaie dans un instant.'), {
      status: 500, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
  }
}
export const GET = run;
export const POST = run;
