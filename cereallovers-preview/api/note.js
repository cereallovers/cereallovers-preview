// POST /api/note: the "dear cereal lovers" form. Answers ok only once the request is saved.
import { deps, json } from './_lib/deps.js';
import { createLead } from './_lib/lead.js';

export async function POST(request) {
  let body;
  try { body = await request.json(); } catch { return json({ ok: false, error: 'bad json' }, 400); }
  try {
    const d = deps();
    const ip = (request.headers.get('x-forwarded-for') || '').split(',')[0].trim();
    const r = await createLead({ ...d, body, ip, base: new URL(request.url).origin });
    if (!r.ok) return json({ ok: false, error: r.error }, r.status || 400);
    if (r.told && r.told.error) console.error('note saved, mail to Laura failed (sweep will retry):', r.id, r.told.error);
    return json({ ok: true });
  } catch (e) {
    console.error('note not saved:', e.message);
    return json({ ok: false, error: 'not saved' }, 503);   // the page then falls back to the visitor's mail app
  }
}
