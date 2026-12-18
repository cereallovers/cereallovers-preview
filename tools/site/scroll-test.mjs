// How hard the phone works while scrolling the whole home page, measured in headless Chrome set up as a
// phone (390x844, 3x screen, processor 4x slower). Serves the site itself, so nothing else needs running.
// (17 Dec 2026, Ivana: "it's still a bit slow".)
//   node tools/site/scroll-test.mjs                      the site as it is now
//   node tools/site/scroll-test.mjs config.json          compare versions: {"runs":2,"step":48,"variants":[{"name":..,"dir":..,"css":..}]}
// "busy" is the processor time the page used; "drawing" is the time spent painting. Lower is lighter.
// Compare versions in the same run: the numbers depend on the Mac and on what else it is doing.
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, extname, resolve } from 'node:path';

const HERE = new URL('.', import.meta.url).pathname;
const cfg = process.argv[2] ? JSON.parse(readFileSync(process.argv[2], 'utf8'))
  : { runs: 1, step: 48, variants: [{ name: 'as it is', dir: join(HERE, '../../cereallovers-preview') }] };
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 9333;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml',
  '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.mp4': 'video/mp4', '.woff2': 'font/woff2' };

// one small static server per site folder
const servers = new Map();
function serve(dir) {
  dir = resolve(dir);
  if (servers.has(dir)) return servers.get(dir);
  const port = 8800 + servers.size;
  createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.endsWith('/')) p += 'index.html';
    const f = join(dir, p);
    if (!f.startsWith(dir) || !existsSync(f) || !statSync(f).isFile()) { res.writeHead(404); return res.end(); }
    const body = readFileSync(f), range = req.headers.range;
    const type = TYPES[extname(f).toLowerCase()] || 'application/octet-stream';
    if (range) {                                                   // videos ask for byte ranges
      const [a, b] = range.replace('bytes=', '').split('-'), s = Number(a), e = b ? Number(b) : body.length - 1;
      res.writeHead(206, { 'Content-Type': type, 'Content-Range': `bytes ${s}-${e}/${body.length}`, 'Accept-Ranges': 'bytes', 'Content-Length': e - s + 1 });
      return res.end(body.subarray(s, e + 1));
    }
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': body.length, 'Accept-Ranges': 'bytes' }); res.end(body);
  }).listen(port, '127.0.0.1');
  servers.set(dir, `http://127.0.0.1:${port}/`);
  return servers.get(dir);
}

const prof = mkdtempSync(join(tmpdir(), 'cl-scroll-'));
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${prof}`, '--no-first-run',
  '--no-default-browser-check', '--mute-audio', '--autoplay-policy=no-user-gesture-required', 'about:blank'], { stdio: 'ignore' });
async function json(path) { for (let i = 0; i < 150; i++) { try { return await (await fetch(`http://127.0.0.1:${PORT}${path}`)).json(); } catch { await sleep(200); } } throw new Error("Chrome did not start within 30 s"); }

async function main() {
  await json('/json/version');
  const page = (await json('/json/list')).find((t) => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r, { once: true }));
  let id = 0; const pending = new Map(); const listeners = new Set();
  ws.addEventListener('message', (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pending.has(d.id)) { const { res, rej } = pending.get(d.id); pending.delete(d.id); d.error ? rej(new Error(JSON.stringify(d.error))) : res(d.result); }
    else listeners.forEach((l) => l(d));
  });
  const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params })); });
  const once = (method) => new Promise((r) => { const l = (d) => { if (d.method === method) { listeners.delete(l); r(d); } }; listeners.add(l); });
  const evalJs = async (expr) => (await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result.value;

  await send('Page.enable'); await send('Runtime.enable'); await send('Performance.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 3, mobile: true });
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await send('Emulation.setCPUThrottlingRate', { rate: 4 });

  const out = {};
  for (let run = 0; run < (cfg.runs || 1); run++) {
    for (const v of cfg.variants) {
      const loaded = once('Page.loadEventFired');
      await send('Page.navigate', { url: serve(v.dir) + '?r=' + Date.now() });
      await loaded; await sleep(2500);
      await evalJs(`(()=>{const s=document.createElement('style');s.textContent=${JSON.stringify((v.css || '') + 'html{scroll-behavior:auto!important}')};document.head.appendChild(s);return 1})()`);
      await sleep(800);
      const events = []; const onData = (d) => { if (d.method === 'Tracing.dataCollected') events.push(...d.params.value); };
      listeners.add(onData);
      await send('Tracing.start', { traceConfig: { includedCategories: ['devtools.timeline', 'disabled-by-default-devtools.timeline'] }, transferMode: 'ReportEvents' });
      const m0 = Object.fromEntries((await send('Performance.getMetrics')).metrics.map((x) => [x.name, x.value]));
      const H = await evalJs(`new Promise(res=>{ const H=document.documentElement.scrollHeight-innerHeight, step=${cfg.step || 48}; let y=0;
        function f(){ y+=step; scrollTo(0,y); if(y<H) requestAnimationFrame(f); else setTimeout(()=>res(H+innerHeight), 600); }
        scrollTo(0,0); requestAnimationFrame(f); })`);
      const m1 = Object.fromEntries((await send('Performance.getMetrics')).metrics.map((x) => [x.name, x.value]));
      const done = once('Tracing.tracingComplete'); await send('Tracing.end'); await done; listeners.delete(onData);
      const paint = events.filter((e) => e.ph === 'X' && e.name === 'Paint').reduce((s, e) => s + (e.dur || 0), 0) / 1e6;
      const r = { busy: m1.TaskDuration - m0.TaskDuration, drawing: paint, H };
      (out[v.name] ||= []).push(r);
      console.error(`run ${run + 1}  ${v.name.padEnd(34)} busy ${r.busy.toFixed(1)} s   drawing ${r.drawing.toFixed(2)} s   (page ${H} px)`);
    }
  }
  const base = cfg.variants[0].name, avg = (k, n) => out[n].reduce((s, r) => s + r[k], 0) / out[n].length;
  console.log('\naverage over ' + (cfg.runs || 1) + ' run(s):');
  for (const v of cfg.variants) {
    const b = avg('busy', v.name), d = avg('drawing', v.name), pb = (b / avg('busy', base) - 1) * 100, pd = (d / avg('drawing', base) - 1) * 100;
    console.log(`  ${v.name.padEnd(34)} busy ${b.toFixed(1)} s (${pb >= 0 ? '+' : ''}${pb.toFixed(0)}%)   drawing ${d.toFixed(2)} s (${pd >= 0 ? '+' : ''}${pd.toFixed(0)}%)`);
  }
  ws.close(); chrome.kill(); process.exit(0);
}
main().catch((e) => { console.error(e); chrome.kill(); process.exit(1); });
