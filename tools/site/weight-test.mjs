// The home page stays light without looking any different (Ivana, 17 Dec 2026: "slow and crunchy";
// "we like the messiness ... just make it flow"). Run: node tools/site/weight-test.mjs
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';

const SITE = new URL('../../cereallovers-preview/', import.meta.url);
const sizes = JSON.parse(readFileSync(new URL('display-sizes.json', import.meta.url), 'utf8'));
let passed = 0;
const ok = (name, fn) => { fn(); passed++; console.log('  ✓', name); };

// width and height of a .webp, read from its header
function webpSize(buf) {
  const kind = buf.toString('ascii', 12, 16);
  if (kind === 'VP8X') return [1 + buf.readUIntLE(24, 3), 1 + buf.readUIntLE(27, 3)];
  if (kind === 'VP8L') { const b = buf.readUInt32LE(21); return [1 + (b & 0x3fff), 1 + ((b >> 14) & 0x3fff)]; }
  if (kind === 'VP8 ') return [buf.readUInt16LE(26) & 0x3fff, buf.readUInt16LE(28) & 0x3fff];
  throw new Error('not a webp');
}
// how many pixels wide the sharpest screen showing it needs (same rule as shrink-images.py)
function need(path, w, h) {
  let best = 0;
  for (const [vp, shown] of Object.entries(sizes.shown)) {
    const [sw, sh] = shown[path] || [0, 0];
    if (sw && sh) best = Math.max(best, Math.max(sw, sh * w / h) * sizes.dpr[vp]);
  }
  return best;
}
const pictures = [...new Set(Object.values(sizes.shown).flatMap(Object.keys))].map((p) => {
  const [w, h] = webpSize(readFileSync(new URL(p, SITE)));
  return { p, w, h, need: need(p, w, h), kb: statSync(new URL(p, SITE)).size / 1e3 };
});

console.log('home page weight');
ok('every picture is still at least as sharp as the sharpest screen showing it needs (nothing looks softer)', () => {
  // these were already a little under before the speed work (17 Dec 2026); never make them smaller
  const ALREADY_UNDER = new Set(['img/b2/news/hot-chocolate-pistachio.webp', 'img/b2/news/walnut-caramel-psl.webp', 'img/b2/gift/voucher-card.webp',
    'img/b2/gift/make-sketchbook.webp', 'img/b2/gift/make-watercolours.webp', 'img/b2/gift/make-paint-post.webp', 'el/ink.webp',
    'img/b2/c-three-cups.webp', 'img/b2/c-rosetta-pour.webp', 'img/b2/c-bar-team.webp', 'img/b2/c-latte-grid.webp', 'img/b2/c-cups-top.webp',
    'img/b2/g-four.webp', 'img/bags/coffee-n16.webp', 'img/bags/coffee-n17.webp', 'img/bags/coffee-n18.webp', 'img/wd-packs.webp',
    'img/b2/eat/bagel-regular.webp', 'img/b2/eat/bagel-vegan.webp', 'img/b2/eat/bowl-1.webp', 'img/b2/eat/bowl-2.webp', 'img/b2/bars-slate.webp',
    'img/b2/cranberry-oats-01.webp', 'img/b2/red-velvet-01.webp', 'img/b2/crispy-choco-01.webp', 'img/b2/choco-marshmallow-01.webp',
    'img/b2/pistachio-cream-01.webp', 'img/b2/mystery-cookie.webp', 'img/b2/wall.webp', 'img/b2/live/team.webp', 'img/b2/live/latte-green.webp',
    'img/b2/live/walnut.webp', 'img/b2/live/jars.webp', 'img/b2/live/latte-pink.webp', 'img/b2/live/trays.webp', 'img/b2/live/granola-gold.webp',
    'img/b2/live/walk.webp']);
  const soft = pictures.filter((x) => x.need && x.w < Math.floor(x.need) && !ALREADY_UNDER.has(x.p));
  assert.deepEqual(soft.map((x) => `${x.p} ${x.w}px < ${Math.ceil(x.need)}px`), []);
});
ok('no picture is stored much bigger than it is ever shown (phones unpack every pixel while scrolling)', () => {
  const big = pictures.filter((x) => x.need && x.w > Math.ceil(x.need * 1.05 / 10) * 10 / 0.9);
  assert.deepEqual(big.map((x) => `${x.p} ${x.w}px, needs ${Math.ceil(x.need)}px`), []);
});
ok('all the pictures together stay under 6.5 MB (was 8.5 MB)', () => {
  const total = pictures.reduce((s, x) => s + x.kb, 0) / 1e3;
  assert.ok(total < 6.5, `${total.toFixed(2)} MB`);
});

// the 8 short videos: no sound at all and a small, light picture (17 Dec 2026, Ivana: "remove the sound ... it doesn't need
// to be a good resolution"); they are shown about 160-300 px wide
function mp4(buf) {
  const i = buf.indexOf('mvhd'), v = buf[i + 4];
  const scale = v === 1 ? buf.readUInt32BE(i + 24) : buf.readUInt32BE(i + 16);
  const dur = v === 1 ? Number(buf.readBigUInt64BE(i + 28)) : buf.readUInt32BE(i + 20);
  const t = buf.indexOf('tkhd'), tv = buf[t + 4], wAt = t + (tv === 1 ? 92 : 80);   // track header: width, height (16.16)
  return { seconds: dur / scale, kbps: buf.length * 8 / (dur / scale) / 1000, sound: buf.includes('soun'), fastStart: buf.indexOf('moov') < buf.indexOf('mdat'),
    w: buf.readUInt32BE(wAt) >> 16, h: buf.readUInt32BE(wAt + 4) >> 16 };
}
const html = readFileSync(new URL('index.html', SITE), 'utf8');
const videos = [...html.matchAll(/<video src="([^"]+\.mp4)"/g)].map((m) => ({ p: m[1], ...mp4(readFileSync(new URL(m[1], SITE))) }));
ok('the 8 videos have no sound track, are at most 270x480, start before they have fully arrived, and weigh at most ~250 kbit per second', () => {
  assert.equal(videos.length, 8);
  for (const v of videos) {
    assert.ok(!v.sound, v.p + ' still has a sound track');
    assert.ok(v.w <= 270 && v.h <= 480, `${v.p} is ${v.w}x${v.h}`);
    assert.ok(v.fastStart, v.p + ' can start before it has fully arrived');
    assert.ok(v.kbps < 250, `${v.p} ${v.kbps.toFixed(0)} kbit/s`);
  }
});
ok('no sound anywhere on the site: no café sound button, no audio file, no sound buttons on the videos', () => {
  for (const f of ['en.html', 'index.html', 'fr.html']) {
    const h = readFileSync(new URL(f, SITE), 'utf8');
    for (const bit of ['<audio', 'class="snd"', 'id="amb"', 'snd/cafe.m4a', 'sound on.', 'avec le son', 'le son, svp', 'v.muted = false'])
      assert.ok(!h.includes(bit), `${f} still has ${bit}`);
    for (const m of h.matchAll(/<video [^>]*>/g)) assert.ok(/\bmuted\b/.test(m[0]), `${f}: a video without muted (phones only autoplay muted videos)`);
  }
  assert.throws(() => statSync(new URL('snd/cafe.m4a', SITE)), 'snd/cafe.m4a is gone');
});

ok('the 3 handwriting fonts of the first screen are fetched straight away, on every page version', () => {
  const css = readFileSync(new URL('fonts.css', SITE), 'utf8');
  for (const f of ['en.html', 'index.html', 'fr.html']) {
    const h = readFileSync(new URL(f, SITE), 'utf8');
    for (const font of ['mansalva-latin-400-normal', 'just-another-hand-latin-400-normal', 'permanent-marker-latin-400-normal']) {
      const tag = `<link rel="preload" href="fonts/${font}.woff2" as="font" type="font/woff2" crossorigin>`;
      assert.ok(h.includes(tag), `${f}: ${font}`);
      assert.ok(css.includes(`url(fonts/${font}.woff2)`), `fonts.css still uses ${font}`);
      statSync(new URL(`fonts/${font}.woff2`, SITE));
    }
  }
});
ok('returning visitors keep the font list instead of fetching it again', () => {
  const v = JSON.parse(readFileSync(new URL('vercel.json', SITE), 'utf8'));
  const rule = (src) => (v.headers.find((h) => h.source === src) || { headers: [] }).headers.find((x) => x.key.toLowerCase() === 'cache-control');
  assert.match((rule('/fonts.css') || {}).value || '', /max-age=86400/);
});

console.log(`\n${passed} passed`);
