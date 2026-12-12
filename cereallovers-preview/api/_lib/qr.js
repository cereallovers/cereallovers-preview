// QR codes with no packages: byte mode (text as UTF-8), levels L/M/Q/H, versions 1–10.
// Follows ISO/IEC 18004 and is checked module for module against Python's segno
// (tools/vouchers/qr-test.mjs).
//   qrMatrix(text, ecl)  → { version, mask, size, rows }   rows[y][x] === true means dark
//   qrRows(text, ecl)    → ['0101…', …] for embedding in a page
//   qrSvg(text, opts)    → one-path SVG string (no width/height, scales with CSS)
//   qrPng(text, opts)    → PNG Buffer (8-bit grey, white quiet zone)
import { deflateSync } from 'node:zlib';
import { Buffer } from 'node:buffer';

const MAX_VERSION = 10;
// Per level, versions 1..10: error-correction codewords per block, and number of blocks.
const EC_PER_BLOCK = {
  L: [7, 10, 15, 20, 26, 18, 20, 24, 30, 18],
  M: [10, 16, 26, 18, 24, 16, 18, 22, 22, 26],
  Q: [13, 22, 18, 26, 18, 24, 18, 22, 20, 24],
  H: [17, 28, 22, 16, 22, 28, 26, 26, 24, 28],
};
const BLOCKS = {
  L: [1, 1, 1, 1, 1, 2, 2, 2, 2, 4],
  M: [1, 1, 1, 2, 2, 4, 4, 4, 5, 5],
  Q: [1, 1, 2, 2, 4, 4, 6, 6, 8, 8],
  H: [1, 1, 2, 4, 4, 4, 5, 6, 8, 8],
};
const LEVEL_BITS = { L: 1, M: 0, Q: 3, H: 2 };   // the two level bits inside the format info
// Centres of the alignment patterns, by version.
const ALIGN = [[], [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];

// Modules left for data + EC once the function patterns are drawn (incl. 0–7 remainder bits).
function rawModules(v) {
  let n = (16 * v + 128) * v + 64;
  if (v >= 2) { const a = Math.floor(v / 7) + 2; n -= (25 * a - 10) * a - 55; }
  if (v >= 7) n -= 36;
  return n;
}
const dataCodewords = (v, ecl) => (rawModules(v) >> 3) - EC_PER_BLOCK[ecl][v - 1] * BLOCKS[ecl][v - 1];
const headerBits = (v) => 4 + (v < 10 ? 8 : 16);   // mode indicator + byte count

// ---- Reed–Solomon over GF(256), field polynomial x^8+x^4+x^3+x^2+1 (0x11D)
const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 0x11d; }
for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
const mul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);

// Generator ∏(x − α^i), i < degree; highest power first, the leading 1 dropped.
function rsGenerator(degree) {
  let g = [1];
  for (let i = 0; i < degree; i++) {
    const next = new Array(g.length + 1).fill(0);
    for (let j = 0; j < g.length; j++) { next[j] ^= g[j]; next[j + 1] ^= mul(g[j], EXP[i]); }
    g = next;
  }
  return g.slice(1);
}
function rsRemainder(data, gen) {
  const rem = new Array(gen.length).fill(0);
  for (const b of data) {
    const factor = b ^ rem.shift();
    rem.push(0);
    for (let i = 0; i < gen.length; i++) rem[i] ^= mul(gen[i], factor);
  }
  return rem;
}

// ---- Data codewords: mode 0100, count, bytes, terminator, byte align, pad 0xEC/0x11.
function encodeData(bytes, v, ecl) {
  const capBits = dataCodewords(v, ecl) * 8, bits = [];
  const put = (val, len) => { for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
  put(0b0100, 4);
  put(bytes.length, headerBits(v) - 4);
  for (const b of bytes) put(b, 8);
  put(0, Math.min(4, capBits - bits.length));
  put(0, (8 - (bits.length % 8)) % 8);
  const out = [];
  for (let i = 0; i < bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  for (let pad = 0xec; out.length < capBits / 8; pad ^= 0xec ^ 0x11) out.push(pad);
  return out;
}

// Split into blocks (short ones first), add EC to each, interleave data then EC.
function interleave(data, v, ecl) {
  const nb = BLOCKS[ecl][v - 1], ecLen = EC_PER_BLOCK[ecl][v - 1], raw = rawModules(v) >> 3;
  const shortBlocks = nb - (raw % nb), shortLen = Math.floor(raw / nb) - ecLen;
  const gen = rsGenerator(ecLen), blocks = [], ecs = [];
  for (let b = 0, k = 0; b < nb; b++) {
    const len = shortLen + (b < shortBlocks ? 0 : 1);
    blocks.push(data.slice(k, k + len));
    ecs.push(rsRemainder(blocks[b], gen));
    k += len;
  }
  const out = [];
  for (let i = 0; i <= shortLen; i++) for (const bl of blocks) if (i < bl.length) out.push(bl[i]);
  for (let i = 0; i < ecLen; i++) for (const ec of ecs) out.push(ec[i]);
  return out;
}

// ---- The grid: function patterns first, `fn` marks modules that data must skip.
function baseGrid(v) {
  const size = 17 + 4 * v;
  const grid = Array.from({ length: size }, () => new Array(size).fill(false));
  const fn = Array.from({ length: size }, () => new Array(size).fill(false));
  const set = (r, c, dark) => { grid[r][c] = dark; fn[r][c] = true; };
  for (let i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }   // timing
  for (const [r0, c0] of [[3, 3], [3, size - 4], [size - 4, 3]]) {                   // finders + separators
    for (let dr = -4; dr <= 4; dr++) for (let dc = -4; dc <= 4; dc++) {
      const r = r0 + dr, c = c0 + dc, d = Math.max(Math.abs(dr), Math.abs(dc));
      if (r >= 0 && c >= 0 && r < size && c < size) set(r, c, d !== 2 && d !== 4);
    }
  }
  const pos = ALIGN[v], last = pos.length - 1;                                        // alignment
  for (let i = 0; i <= last; i++) for (let j = 0; j <= last; j++) {
    if ((i === 0 && (j === 0 || j === last)) || (i === last && j === 0)) continue;   // finder corners
    for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) set(pos[i] + dr, pos[j] + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1);
  }
  // Reserve format info (+ dark module) and version info. They stay light while the masks
  // are scored and are drawn afterwards, as segno does.
  for (let i = 0; i < 9; i++) if (i !== 6) { set(8, i, false); set(i, 8, false); }
  for (let i = 0; i < 8; i++) { set(8, size - 1 - i, false); set(size - 1 - i, 8, false); }
  for (let i = 0; v >= 7 && i < 18; i++) {
    const a = size - 11 + (i % 3), b = Math.floor(i / 3);
    set(b, a, false); set(a, b, false);
  }
  return { size, grid, fn };
}

// Zigzag: two-module columns from the right, alternately up and down, skipping column 6.
function placeCodewords({ size, grid, fn }, codewords) {
  const total = codewords.length * 8;
  let k = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    const up = ((right + 1) & 2) === 0;
    for (let vert = 0; vert < size; vert++) {
      const r = up ? size - 1 - vert : vert;
      for (const c of [right, right - 1]) {
        if (fn[r][c]) continue;
        grid[r][c] = k < total && ((codewords[k >> 3] >>> (7 - (k & 7))) & 1) === 1;   // remainder bits: light
        k++;
      }
    }
  }
}

// ---- Masks (r = row, c = column) and the four penalty rules.
const MASKS = [
  (r, c) => (r + c) % 2 === 0,
  (r) => r % 2 === 0,
  (r, c) => c % 3 === 0,
  (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
  (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
  (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
];

function penalty(grid) {
  const n = grid.length, lines = [];
  for (let i = 0; i < n; i++) lines.push(grid[i].map(Number).join(''), grid.map((row) => +row[i]).join(''));
  let score = 0;
  for (const s of lines) {
    // N1: a run of 5+ same-colour modules costs 3, +1 per extra module
    for (const run of s.match(/0{5,}|1{5,}/g) || []) score += run.length - 2;
    // N3: 1:1:3:1:1 finder look-alike with 4 light modules on at least one side (outside the
    // symbol counts as light). Counted once per hit; the search resumes like segno's.
    for (let i = s.indexOf('1011101'); i !== -1;) {
      const hit = !s.slice(Math.max(0, i - 4), i).includes('1') || !s.slice(i + 7, i + 11).includes('1');
      if (hit) score += 40;
      i = s.indexOf('1011101', i + (hit ? 7 : 4));
    }
  }
  let dark = 0;
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    const m = grid[r][c];
    if (m) dark++;
    if (r && c && m === grid[r - 1][c] && m === grid[r][c - 1] && m === grid[r - 1][c - 1]) score += 3;  // N2: 2×2 block
  }
  return score + 10 * Math.floor(Math.abs(20 * dark - 10 * n * n) / (n * n));   // N4: 10 per 5 % away from half
}

// ---- Format info (BCH 15,5 masked with 0x5412) and version info (BCH 18,6).
function drawFormat(grid, size, ecl, mask) {
  const data = (LEVEL_BITS[ecl] << 3) | mask;
  let rem = data;
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  const bits = ((data << 10) | rem) ^ 0x5412, bit = (i) => ((bits >>> i) & 1) === 1;
  for (let i = 0; i < 6; i++) grid[i][8] = bit(i);
  grid[7][8] = bit(6); grid[8][8] = bit(7); grid[8][7] = bit(8);
  for (let i = 9; i < 15; i++) grid[8][14 - i] = bit(i);
  for (let i = 0; i < 8; i++) grid[8][size - 1 - i] = bit(i);
  for (let i = 8; i < 15; i++) grid[size - 15 + i][8] = bit(i);
  grid[size - 8][8] = true;   // the dark module
}
function drawVersion(grid, size, v) {
  let rem = v;
  for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
  const bits = (v << 12) | rem;
  for (let i = 0; i < 18; i++) {
    const dark = ((bits >>> i) & 1) === 1, a = size - 11 + (i % 3), b = Math.floor(i / 3);
    grid[b][a] = dark; grid[a][b] = dark;
  }
}

export function qrMatrix(text, ecl = 'M') {
  ecl = String(ecl).toUpperCase();
  if (!EC_PER_BLOCK[ecl]) throw new Error(`QR: error-correction level must be L, M, Q or H, not "${ecl}"`);
  const bytes = Buffer.from(String(text), 'utf8');
  let v = 1;
  while (v <= MAX_VERSION && headerBits(v) + 8 * bytes.length > dataCodewords(v, ecl) * 8) v++;
  if (v > MAX_VERSION) {
    const max = Math.floor((dataCodewords(MAX_VERSION, ecl) * 8 - headerBits(MAX_VERSION)) / 8);
    throw new Error(`QR: text is ${bytes.length} bytes, too long; level ${ecl} holds at most ${max} bytes (version ${MAX_VERSION})`);
  }
  const g = baseGrid(v);
  placeCodewords(g, interleave(encodeData(bytes, v, ecl), v, ecl));
  let best = null;   // lowest penalty wins; on a tie the lower mask number stays
  for (let m = 0; m < 8; m++) {
    const rows = g.grid.map((row, r) => row.map((on, c) => (g.fn[r][c] ? on : on !== MASKS[m](r, c))));
    const score = penalty(rows);
    if (!best || score < best.score) best = { mask: m, score, rows };
  }
  drawFormat(best.rows, g.size, ecl, best.mask);
  if (v >= 7) drawVersion(best.rows, g.size, v);
  return { version: v, mask: best.mask, size: g.size, rows: best.rows };
}

export const qrRows = (text, ecl = 'M') => qrMatrix(text, ecl).rows.map((row) => row.map((on) => (on ? '1' : '0')).join(''));

// Dark modules as one <path>, each horizontal run one rectangle.
export function qrSvg(text, { dark = '#000', margin = 0, ecl = 'M' } = {}) {
  const { size, rows } = qrMatrix(text, ecl);
  let d = '';
  rows.forEach((row, y) => {
    for (let x = 0, w; x < size; x += w + 1) {
      for (w = 0; x + w < size && row[x + w];) w++;
      if (w) d += `M${x + margin} ${y + margin}h${w}v1h-${w}z`;
    }
  });
  const n = size + 2 * margin, fill = String(dark).replace(/"/g, '&quot;');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges"><path fill="${fill}" d="${d}"/></svg>`;
}

// ---- PNG by hand: signature, IHDR, one zlib IDAT, IEND; each chunk with its CRC-32.
const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {   // length, type, data, CRC of type + data
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0); out.write(type, 4, 'latin1'); data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

export function qrPng(text, { scale = 8, margin = 4, ecl = 'M' } = {}) {
  if (!Number.isInteger(scale) || scale < 1 || !Number.isInteger(margin) || margin < 0) {
    throw new Error('QR: scale must be a whole number ≥ 1 and margin a whole number ≥ 0');
  }
  const { size, rows } = qrMatrix(text, ecl);
  const px = (size + 2 * margin) * scale, line = px + 1;
  const raw = Buffer.alloc(px * line, 255);   // white everywhere
  for (let y = 0; y < px; y++) {
    raw[y * line] = 0;                          // filter type 0 (none) for each scanline
    const r = Math.floor(y / scale) - margin;
    for (let x = 0; r >= 0 && r < size && x < px; x++) {
      const c = Math.floor(x / scale) - margin;
      if (c >= 0 && c < size && rows[r][c]) raw[y * line + 1 + x] = 0;
    }
  }
  const ihdr = Buffer.alloc(13);                // width, height, depth 8, colour type 0 (grey), 0, 0, 0
  ihdr.writeUInt32BE(px, 0); ihdr.writeUInt32BE(px, 4); ihdr[8] = 8;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
  ]);
}
