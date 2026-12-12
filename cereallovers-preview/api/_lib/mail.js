// Sending. With RESEND_API_KEY set, mail goes out through Resend (EU region, from @cereallovers.lu).
// Without it, nothing is sent: each message is kept in an "outbox" list in storage, so the whole
// chain can be tested before the domain is verified.

export function resendMailer(env = process.env, store) {
  const key = env.RESEND_API_KEY;
  const from = env.MAIL_FROM || 'Demandes Cereal Lovers <demandes@cereallovers.lu>';
  return async function send(msg) {
    const out = {
      from: msg.from || from,
      to: list(msg.to),
      cc: list(msg.cc),
      reply_to: list(msg.replyTo),
      subject: msg.subject,
      html: msg.html,
      text: msg.text,
      attachments: msg.attachments,            // [{ filename, content (base64) }]
    };
    if (!out.attachments) delete out.attachments;
    if (!out.cc.length) delete out.cc;
    if (!out.reply_to.length) delete out.reply_to;
    if (!key) {
      if (store) await store.lpush('outbox', JSON.stringify({ at: Date.now(), ...out }));
      return { id: 'outbox', outbox: true };
    }
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + key,
        'Content-Type': 'application/json',
        ...(msg.idempotencyKey ? { 'Idempotency-Key': msg.idempotencyKey } : {}),
      },
      body: JSON.stringify(out),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error('resend ' + r.status + ': ' + (j.message || j.name || 'error'));
    return j;
  };
}

function list(v) {
  if (!v) return [];
  return (Array.isArray(v) ? v : String(v).split(',')).map((s) => s.trim()).filter(Boolean);
}
