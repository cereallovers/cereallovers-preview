// What the three endpoints share: storage, sending, settings.
import { redisStore } from './store.js';
import { resendMailer } from './mail.js';
import { settings } from './lead.js';

export function deps(env = process.env) {
  const store = redisStore(env);
  return { store, send: resendMailer(env, store), cfg: settings(env), now: Date.now() };
}

export const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

export const html = (body, status = 200) =>
  new Response(body, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } });
