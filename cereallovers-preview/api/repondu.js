// /repondu (rewritten to /api/repondu): the page behind "J'ai répondu".
// GET only shows the choices (mail scanners open links; opening must never close anything).
// POST, from the page's own form, closes the request and tells hello@.
import { deps, html } from './_lib/deps.js';
import { verify, closeLead } from './_lib/lead.js';
import { formPage, donePage, errorPage } from './_lib/templates.js';

export async function GET(request) {
  const q = new URL(request.url).searchParams, i = q.get('i'), t = q.get('t');
  const d = deps();
  if (!verify(i, t, d.cfg.secret)) return html(errorPage("Ce lien n'est pas valable."), 403);
  const lead = await d.store.hgetall('lead:' + i);
  if (!lead.id) return html(errorPage("Cette demande n'existe plus."), 404);
  return html(lead.status === 'open' ? formPage(lead, i, t) : donePage(lead, true));
}

export async function POST(request) {
  const f = new URLSearchParams(await request.text());
  const i = f.get('i'), t = f.get('t');
  const d = deps();
  if (!verify(i, t, d.cfg.secret)) return html(errorPage("Ce lien n'est pas valable."), 403);
  const r = await closeLead({ ...d, id: i, outcome: f.get('outcome'), note: f.get('note') });
  if (!r.ok) return html(errorPage("Cette demande n'existe plus."), 404);
  if (r.report && r.report.error) console.error('report to hello@ failed (sweep will retry):', i, r.report.error);
  return html(donePage(r.lead, r.already));
}
