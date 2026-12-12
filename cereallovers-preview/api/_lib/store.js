// Upstash Redis over its REST API (no package needed). The Vercel Marketplace
// integration sets KV_REST_API_URL / KV_REST_API_TOKEN; plain Upstash names work too.
// Every key carries the Vercel environment, so preview tests never mix with real requests.

export function redisStore(env = process.env) {
  const url = env.KV_REST_API_URL || env.UPSTASH_REDIS_REST_URL;
  const token = env.KV_REST_API_TOKEN || env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) throw new Error('storage is not connected (KV_REST_API_URL / KV_REST_API_TOKEN missing)');
  const prefix = 'cl:' + (env.VERCEL_ENV || 'dev') + ':';

  async function cmd(...args) {
    const r = await fetch(url, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(args.map(String)),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.error) throw new Error('redis ' + args[0] + ': ' + (j.error || r.status));
    return j.result;
  }
  const k = (key) => prefix + key;
  // many commands in one round trip (Upstash /pipeline)
  async function pipe(cmds) {
    if (!cmds.length) return [];
    const r = await fetch(url.replace(/\/$/, '') + '/pipeline', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(cmds.map((c) => c.map(String))),
    });
    const j = await r.json().catch(() => null);
    if (!r.ok || !Array.isArray(j)) throw new Error('redis pipeline: ' + r.status);
    return j.map((x) => { if (x.error) throw new Error('redis: ' + x.error); return x.result; });
  }
  const pairs = (arr) => { const o = {}; for (let i = 0; i < (arr || []).length; i += 2) o[arr[i]] = arr[i + 1]; return o; };

  return {
    async hset(key, obj) { const a = []; for (const [f, v] of Object.entries(obj)) a.push(f, v ?? ''); return cmd('HSET', k(key), ...a); },
    async hsetnx(key, field, value) { return (await cmd('HSETNX', k(key), field, value)) === 1; },
    async hdel(key, field) { return cmd('HDEL', k(key), field); },
    async hgetall(key) { return pairs(await cmd('HGETALL', k(key))); },
    async hgetallMany(keys) {
      const out = [];
      for (let i = 0; i < keys.length; i += 200) out.push(...(await pipe(keys.slice(i, i + 200).map((x) => ['HGETALL', k(x)]))).map(pairs));
      return out;
    },
    async expire(key, seconds) { return cmd('EXPIRE', k(key), seconds); },
    async zadd(key, score, member) { return cmd('ZADD', k(key), score, member); },
    async zrem(key, member) { return cmd('ZREM', k(key), member); },
    async zrange(key) { return (await cmd('ZRANGE', k(key), 0, -1)) || []; },
    async zrangebyscore(key, min, max) { return (await cmd('ZRANGEBYSCORE', k(key), min, max)) || []; },
    async incrWindow(key, seconds) {           // a counter that starts its own clock on first use
      const n = await cmd('INCR', k(key));
      if (n === 1) await cmd('EXPIRE', k(key), seconds);
      return n;
    },
    async lpush(key, value) { await cmd('LPUSH', k(key), value); return cmd('LTRIM', k(key), 0, 199); },
    async lrange(key, n = 50) { return (await cmd('LRANGE', k(key), 0, n - 1)) || []; },
  };
}

// The same interface in memory, for the local tests.
export function memoryStore() {
  const h = new Map(), z = new Map(), c = new Map(), l = new Map();
  return {
    _h: h, _z: z, _l: l,
    async hset(key, obj) { const o = h.get(key) || {}; for (const [f, v] of Object.entries(obj)) o[f] = String(v ?? ''); h.set(key, o); },
    async hsetnx(key, f, v) { const o = h.get(key) || {}; if (f in o) return false; o[f] = String(v); h.set(key, o); return true; },
    async hdel(key, f) { const o = h.get(key); if (o) delete o[f]; },
    async hgetall(key) { return { ...(h.get(key) || {}) }; },
    async hgetallMany(keys) { return keys.map((key) => ({ ...(h.get(key) || {}) })); },
    async expire() {},
    async zadd(key, s, m) { const o = z.get(key) || new Map(); o.set(m, Number(s)); z.set(key, o); },
    async zrem(key, m) { z.get(key)?.delete(m); },
    async zrange(key) { return [...(z.get(key) || new Map()).entries()].sort((a, b) => a[1] - b[1]).map((e) => e[0]); },
    async zrangebyscore(key, min, max) { return [...(z.get(key) || new Map()).entries()].filter((e) => e[1] >= min && e[1] <= max).sort((a, b) => a[1] - b[1]).map((e) => e[0]); },
    async incrWindow(key) { const n = (c.get(key) || 0) + 1; c.set(key, n); return n; },
    async lpush(key, v) { const a = l.get(key) || []; a.unshift(v); l.set(key, a.slice(0, 200)); },
    async lrange(key, n = 50) { return (l.get(key) || []).slice(0, n); },
  };
}
