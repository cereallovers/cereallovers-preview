// Proves cereallovers-preview/api/_lib/qr.js right: every module against Python's segno
// (version, mask and grid, mask NOT forced), then the PNG and SVG outputs.
// Run: node tools/vouchers/qr-test.mjs        (needs python3 with segno: pip install segno)
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import zlib from 'node:zlib';
import { qrMatrix, qrRows, qrSvg, qrPng } from '../../cereallovers-preview/api/_lib/qr.js';

let passed = 0, failed = 0;
const ok = (name, fn) => {
  try { const note = fn(); passed++; console.log('  ✓', name + (note ? '  ' + note : '')); }
  catch (e) { failed++; console.log('  ✗', name, '\n     ', e.message.split('\n').join('\n      ')); }
};
const bits = (rows) => rows.map((r) => r.map((on) => (on ? '1' : '0')).join(''));

// Varied ASCII filler (deterministic), so boundary strings are not one letter repeated.
const ALPH = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789-./:_?=&';
function filler(n) {
  let s = '', x = n * 7919 + 17;
  for (let i = 0; i < n; i++) { x = (Math.imul(x, 1103515245) + 12345) >>> 0; s += ALPH[(x >>> 16) % ALPH.length]; }
  return s;
}
// Byte lengths on both sides of version limits (byte mode): v1 H7 Q11 M14 L17, v2 M26 L32,
// v3 M42 L53, v4 M62, v5 M84 L106, v8 Q108, v10 H119, v7 M122, v10 Q151, v8 M152, v9 M180,
// v8 L192, v10 M213, v9 L230, v10 L271 (v10 also switches to a 16-bit count).
const LENGTHS = [7, 8, 11, 12, 14, 15, 17, 18, 26, 27, 32, 33, 42, 43, 53, 54, 62, 63, 84, 85, 106, 107,
  108, 109, 119, 120, 122, 123, 151, 152, 153, 180, 181, 192, 193, 200, 213, 214, 230, 231, 271, 272];
const TEXTS = [
  'https://www.cereallovers.lu/bon/CL-7K3M-Q9TX',
  'https://cereallovers-preview-git-workspace-cereal-lovers.vercel.app/bon/CL-SNK6-93T9',
  'A',
  'Café crème au lait – 3,50 €',
  'é'.repeat(7),                 // 14 bytes: v1-M full
  'é'.repeat(7) + 'x',           // 15 bytes: needs v2-M (bytes count, not characters)
  '€'.repeat(5),
  'Bol de céréales 🥣 pour 2',
  'xxx2', 'xxxxxxx6', 'xxxxx1924', 'xxxxxxxxxxx1210',   // here rule N4 (dark ratio) decides the mask
  ...LENGTHS.map(filler),
];
const LEVELS = ['L', 'M', 'Q', 'H'];

// ---- 1. segno, one python run for every (text, level)
// segno 1.6.6 has one padding bug: write_padding_bits() always adds 8 - len % 8 zero bits, so a
// stream already on a byte boundary gets a whole extra 0x00 codeword before the 0xEC/0x11 pads
// (against its own docstring and ISO 18004 §7.4.10). In byte mode that is every symbol that is
// not exactly full. Readers ignore it (it sits after the terminator), but it changes the grid and
// so the mask. We compare against segno with that one line fixed, and prove for every case that
// stock segno's data bits differ from the fixed ones only by that inserted 0x00 byte.
const PY = `
import sys, json, segno
from segno import encoder as E
stock_pad, stock_final, seen = E.write_padding_bits, E.make_final_message, []
def iso_pad(buff, version, length):          # pad only up to the next codeword boundary
    buff.extend([0] * ((8 - length % 8) % 8))
def capture(version, error, buff):           # records the data bits, changes nothing
    seen.append(bytes(buff.getbits()))
    return stock_final(version, error, buff)
E.make_final_message = capture
def make(c, version, pad):
    E.write_padding_bits = pad
    q = segno.make(c['text'], error=c['ecl'], version=version, boost_error=False, mode='byte',
                   micro=False, encoding='utf-8')   # mask left to segno
    return q, seen[-1]
out = []
for c in json.loads(sys.stdin.buffer.read().decode('utf-8')):
    r = {'auto': make(c, None, iso_pad)[0].version, 'autoStock': make(c, None, stock_pad)[0].version}
    v = c['version']
    if v:
        q, iso = make(c, v, iso_pad)
        s, stock = make(c, v, stock_pad)
        end = 4 + (8 if v < 10 else 16) + 8 * len(c['text'].encode('utf-8')) + 4   # after the terminator
        r.update(version=q.version, mask=q.mask, rows=[''.join(map(str, row)) for row in q.matrix],
                 padOnly=stock[:len(iso)] == (iso[:end] + bytes(8) + iso[end:])[:len(iso)])
    out.append(r)
sys.stdout.write(json.dumps(out))
`;
const cases = [];
for (const text of TEXTS) {
  for (const ecl of LEVELS) {
    let ours = null, error = null;
    try { ours = qrMatrix(text, ecl); } catch (e) { error = e; }
    cases.push({ text, ecl, ours, error, version: ours ? ours.version : 0 });
  }
}
const py = spawnSync('python3', ['-c', PY], {
  input: JSON.stringify(cases.map(({ text, ecl, version }) => ({ text, ecl, version }))),
  encoding: 'utf8', maxBuffer: 256 * 1024 * 1024,
});
if (py.status !== 0) { console.error('python3/segno failed:\n' + (py.stderr || py.error)); process.exit(2); }
const refs = JSON.parse(py.stdout);

console.log(`qr.js against segno (${cases.length} text × level pairs)`);
TEXTS.forEach((text, t) => {
  const bytes = Buffer.byteLength(text);
  const label = text.length > 46 ? JSON.stringify(text.slice(0, 43) + '…') : JSON.stringify(text);
  ok(`${String(bytes).padStart(3)} B ${label}`, () => {
    const notes = [];
    LEVELS.forEach((ecl, l) => {
      const c = cases[t * 4 + l], ref = refs[t * 4 + l];
      if (c.error) {
        assert.match(c.error.message, /too long/, `${ecl}: ${c.error.message}`);
        assert.ok(ref.auto > 10, `${ecl}: we said too long, segno fits it in version ${ref.auto}`);
        notes.push(`${ecl} too long (segno v${ref.auto})`);
        return;
      }
      const { version, mask, size } = c.ours;
      assert.equal(ref.auto, version, `${ecl}: segno picks version ${ref.auto}, we picked ${version}`);
      assert.equal(ref.autoStock, version, `${ecl}: stock segno picks version ${ref.autoStock}`);
      assert.equal(ref.version, version, `${ecl}: segno made version ${ref.version}`);
      assert.ok(ref.padOnly, `${ecl}: stock segno's data bits differ by more than its extra 0x00 pad byte`);
      assert.equal(ref.mask, mask, `${ecl} v${version}: segno chose mask ${ref.mask}, we chose ${mask}`);
      const ours = qrRows(text, ecl);
      assert.deepEqual(ours, bits(c.ours.rows), `${ecl}: qrRows disagrees with qrMatrix`);
      assert.equal(ref.rows.length, size, `${ecl}: segno size ${ref.rows.length}, ours ${size}`);
      for (let y = 0; y < size; y++) {
        const x = [...ref.rows[y]].findIndex((b, i) => b !== ours[y][i]);
        assert.ok(x < 0 && ours[y].length === size, `${ecl} v${version} m${mask}: first different module at row ${y}, column ${x}`);
      }
      notes.push(`${ecl} v${version}/m${mask}`);
    });
    return notes.join(' · ');
  });
});
ok('bad level is refused, too-long text says so', () => {
  assert.throws(() => qrMatrix('a', 'X'), /L, M, Q or H/);
  assert.throws(() => qrMatrix('x'.repeat(120), 'H'), /120 bytes, too long; level H holds at most 119 bytes/);
});

// ---- 2. PNG
console.log('PNG');
for (const { scale, margin } of [{ scale: 8, margin: 4 }, { scale: 3, margin: 1 }]) {
  ok(`qrPng scale ${scale} margin ${margin}`, () => {
    const text = TEXTS[0], png = qrPng(text, { scale, margin }), { size, rows } = qrMatrix(text);
    assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 'PNG signature');
    const chunks = [];
    for (let off = 8; off < png.length;) {
      const len = png.readUInt32BE(off), type = png.toString('latin1', off + 4, off + 8);
      const crc = png.readUInt32BE(off + 8 + len);
      if (zlib.crc32) assert.equal(zlib.crc32(png.subarray(off + 4, off + 8 + len)), crc, `${type} CRC (vs node:zlib)`);
      chunks.push({ type, data: png.subarray(off + 8, off + 8 + len) });
      off += 12 + len;
    }
    assert.deepEqual(chunks.map((c) => c.type), ['IHDR', 'IDAT', 'IEND']);
    const ihdr = chunks[0].data, w = ihdr.readUInt32BE(0), h = ihdr.readUInt32BE(4);
    assert.equal(w, (size + 2 * margin) * scale, 'width');
    assert.equal(h, w, 'height');
    assert.deepEqual([...ihdr.subarray(8)], [8, 0, 0, 0, 0], '8-bit grey, no interlace');
    const raw = zlib.inflateSync(chunks[1].data);
    assert.equal(raw.length, h * (1 + w), 'IDAT size = height × (1 + width)');
    const px = (x, y) => raw[y * (w + 1) + 1 + x], mid = (m) => (margin + m) * scale + (scale >> 1);
    for (let y = 0; y < h; y++) assert.equal(raw[y * (w + 1)], 0, `filter byte, row ${y}`);
    assert.equal(px(mid(3), mid(3)), 0, 'centre of the top-left finder is black');
    assert.equal(px(mid(0), mid(size - 1)), 0, 'corner of the bottom-left finder is black');
    assert.equal(px(0, 0), 255, 'quiet zone is white');
    assert.equal(px(w - 1, h - 1), 255, 'quiet zone is white (far corner)');
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      assert.equal(px(mid(x), mid(y)), rows[y][x] ? 0 : 255, `module ${x},${y}`);
    }
    return `${w}×${h}px, ${png.length} bytes, every module checked`;
  });
}

// ---- 3. SVG
console.log('SVG');
for (const margin of [0, 4]) {
  ok(`qrSvg margin ${margin}`, () => {
    const text = TEXTS[1], svg = qrSvg(text, { margin, dark: '#3b2a1a' }), { size, rows } = qrMatrix(text);
    const n = size + 2 * margin;
    assert.ok(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"'), 'xmlns');
    assert.ok(svg.includes(`viewBox="0 0 ${n} ${n}"`), `viewBox 0 0 ${n} ${n}`);
    assert.ok(svg.includes('shape-rendering="crispEdges"'), 'crispEdges');
    assert.equal(svg.split('<path').length - 1, 1, 'exactly one <path');
    assert.doesNotMatch(svg, /\s(width|height)=/, 'no width/height');
    // Redraw the path and compare it with the matrix: every dark module once, nothing else.
    const d = svg.match(/ d="([^"]*)"/)[1], run = /M(\d+) (\d+)h(\d+)v1h-\3z/g, grid = Array.from({ length: n }, () => new Array(n).fill(0));
    assert.equal(d.replace(run, ''), '', 'path is only runs');
    let runs = 0;
    for (const [, x, y, w] of d.matchAll(run)) { runs++; for (let i = 0; i < +w; i++) grid[+y][+x + i]++; }
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const inside = y >= margin && x >= margin && y < margin + size && x < margin + size;
      assert.equal(grid[y][x], inside && rows[y - margin][x - margin] ? 1 : 0, `cell ${x},${y}`);
    }
    return `${runs} runs, ${svg.length} chars`;
  });
}

console.log(`${passed} passed${failed ? `, ${failed} failed` : ''}`);
process.exitCode = failed ? 1 : 0;
