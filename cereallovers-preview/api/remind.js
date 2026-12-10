// GET /api/remind: run by Vercel Cron every 15 minutes (production only). Sends what is due.
// ?outbox=1 lists the last messages kept instead of sent (before Resend is connected, and in tests).
import { deps, json } from './_lib/deps.js';
import { sweep } from './_lib/lead.js';

export async function GET(request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get('authorization') !== 'Bearer ' + secret) return json({ ok: false }, 401);
  const d = deps();
  if (new URL(request.url).searchParams.get('outbox')) {
    const items = (await d.store.lrange('outbox', 20)).map((s) => { const m = JSON.parse(s); return { at: new Date(m.at).toISOString(), to: m.to, cc: m.cc, reply_to: m.reply_to, subject: m.subject, link: ((m.text || '').match(/https?:\/\/\S+\/repondu\S*/) || [])[0] }; });
    return json({ ok: true, outbox: items });
  }
  const done = await sweep(d);
  if (done.some((x) => x.error)) console.error('sweep errors:', JSON.stringify(done.filter((x) => x.error)));
  return json({ ok: true, done });
}
