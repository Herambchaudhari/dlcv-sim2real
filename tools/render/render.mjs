// DLCV final project — render tool, driver side (milestone 4: the full run over classes.csv).
// DATA-GENERATION TOOL WRITTEN BY CLAUDE (AI), at Heramb's request, 1 Dec 2026. Not part of the submitted notebook;
// disclose in the report's AI-use note.
//
//   node render.mjs all [perClass=200] [set=A] [seed=1]
//       every model in data/classes.csv; each class gets `perClass` images split evenly over its models;
//       → data/renders/<set>/<class>/<id>.jpg + data/renders/<set>/renders.csv (one row per image, every setting)
//   node render.mjs one <model> <prefix> [n=10] [seed=1]
//       test views of one model → data/renders/test/<prefix>_000.jpg … + <prefix>_views.csv
//       <model> is a path under ~/Desktop/Build (e.g. /startup-city/assets/uber/taxi.glb) or code:<kind>:<name>
//
// How it works: a tiny HTTP server serves ~/Desktop/Build (three.js + the models) and page.html, and saves what the page
// POSTs to /save/<dir>/<name>. ONE headless Chrome (a slot from Startup City's chrome-pool, the machine-wide cap) loads
// the page once per model over the DevTools protocol and waits for window.done.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { writeFileSync, readFileSync, mkdirSync, mkdtempSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, extname, normalize, dirname, basename } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { homedir } from 'node:os';

const HERE = dirname(fileURLToPath(import.meta.url));
const PROJECT = join(HERE, '../..');
// Folder that holds startup-city/ (the 3D models, three.js and the Chrome helper). Not in this repo: set BUILD_DIR to it.
const BUILD = process.env.BUILD_DIR ?? join(homedir(), 'Desktop/Build');
const { acquireSlot, launchChrome, releaseSlot } = await import(pathToFileURL(join(BUILD, 'startup-city/tools/qa/chrome-pool.mjs')));
const PORT = 8881, CDP = 9881;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.glb': 'model/gltf-binary',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.ktx2': 'image/ktx2', '.bin': 'application/octet-stream' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const safe = (x) => basename(String(x)).replace(/[^\w.-]/g, '_');

const MODE = process.argv[2] ?? 'one';
let OUT_ROOT;

// ---- 1. the server ----
const server = createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  try {
    if (path === '/page') {
      res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end(await readFile(join(HERE, 'page.html')));
    }
    if (path.startsWith('/save/') && req.method === 'POST') {
      const parts = path.slice(6).split('/');
      const dir = parts.length > 1 ? join(OUT_ROOT, safe(parts[0])) : OUT_ROOT;
      mkdirSync(dir, { recursive: true });
      const chunks = []; for await (const c of req) chunks.push(c);
      writeFileSync(join(dir, safe(parts.at(-1))), Buffer.concat(chunks));
      res.writeHead(200); return res.end('ok');
    }
    const file = normalize(join(BUILD, path));
    if (!file.startsWith(BUILD + '/')) throw new Error('outside Build');
    const body = await readFile(file);
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' }); res.end(body);
  } catch { res.writeHead(404); res.end(); }
}).listen(PORT, '127.0.0.1');

// ---- 2. headless Chrome + a DevTools connection ----
let chrome, ws, send, pageErrors = [];
async function startChrome() {
  await acquireSlot('dlcv render.mjs');
  const profile = mkdtempSync(join(tmpdir(), 'dlcv-render-'));
  chrome = launchChrome('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
    '--headless=new', `--remote-debugging-port=${CDP}`, `--user-data-dir=${profile}`, '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader', '--hide-scrollbars', '--mute-audio', 'about:blank'], profile);
  for (let i = 0; i < 60 && !ws; i++) {
    try {
      const page = (await (await fetch(`http://127.0.0.1:${CDP}/json`)).json()).find((t) => t.type === 'page');
      if (page) ws = new WebSocket(page.webSocketDebuggerUrl);
    } catch { /* Chrome not up yet */ }
    await sleep(250);
  }
  if (!ws) throw new Error('Chrome did not start');
  if (ws.readyState !== WebSocket.OPEN) await new Promise((r) => ws.addEventListener('open', r));
  let seq = 0; const pending = new Map();
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    if (m.method === 'Runtime.exceptionThrown') pageErrors.push(m.params.exceptionDetails?.exception?.description ?? m.params.exceptionDetails?.text);
  });
  send = (method, params = {}) => new Promise((r) => { const id = ++seq; pending.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
  await send('Runtime.enable');
}

// render n views of one model; returns the page's list of per-image settings
async function renderModel({ model, n, seed, dir = '', prefix = '' }) {
  pageErrors = [];
  const qs = new URLSearchParams({ model, n: String(n), seed: String(seed), dir });
  if (prefix) qs.set('prefix', prefix);
  await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/page?${qs}` });
  for (let i = 0; i < 240 + n * 4; i++) {   // up to 2 min + 2 s per view
    await sleep(250);
    const r = await send('Runtime.evaluate', { expression: 'window.done ? JSON.stringify(window.result) : null', returnByValue: true });
    const val = r.result?.result?.value;
    if (val) { const res = JSON.parse(val); if (!res.ok) throw new Error(res.error); return res.views; }
    if (pageErrors.length) throw new Error(pageErrors.join(' | '));
  }
  throw new Error('timed out waiting for the page');
}

const csvCell = (x) => (/[",\n]/.test(String(x)) ? `"${String(x).replace(/"/g, '""')}"` : String(x));
function parseCSV(text) {   // small CSV reader (quoted fields allowed)
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch; }
    else if (ch === '"') q = true; else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; } else if (ch !== '\r') cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const [head, ...body] = rows; return body.filter((r) => r.length > 1).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
}
// classes.csv row → what the page loads
function specFor(row) {
  if (row.render_with === 'glb') return row.path.replace(BUILD, '');
  const m = row.model;
  if (m.startsWith('snow__fir_')) return 'code:snowfir:' + m.slice(10);
  if (m.startsWith('snow__')) return 'code:snowcar:' + m.slice(6);
  if (m.startsWith('columbia__')) return 'code:columbia:' + m.slice(10);
  throw new Error('no loader for ' + m);
}

// ---- 3. the runs ----
let failed = false;
try {
  await startChrome();
  if (MODE === 'one') {
    const model = process.argv[3] ?? '/startup-city/assets/nvidia/coffee_mug.glb', prefix = safe(process.argv[4] ?? 'mug');
    const n = +(process.argv[5] ?? 10), seed = +(process.argv[6] ?? 1);
    OUT_ROOT = join(PROJECT, 'data/renders/test'); mkdirSync(OUT_ROOT, { recursive: true });
    const views = await renderModel({ model, n, seed, prefix });
    const cols = Object.keys(views[0]);
    writeFileSync(join(OUT_ROOT, `${prefix}_views.csv`), [['model', ...cols].join(','), ...views.map((v) => [model, ...cols.map((k) => v[k])].map(csvCell).join(','))].join('\n') + '\n');
    console.log(`saved ${views.length} views + ${prefix}_views.csv`);
  } else if (MODE === 'all') {
    const perClass = +(process.argv[3] ?? 200), set = safe(process.argv[4] ?? 'A'), seed = +(process.argv[5] ?? 1);
    OUT_ROOT = join(PROJECT, 'data/renders', set);
    if (existsSync(join(OUT_ROOT, 'renders.csv'))) throw new Error(`${OUT_ROOT}/renders.csv exists: move it away first (no silent overwrite)`);
    mkdirSync(OUT_ROOT, { recursive: true });
    const rows = parseCSV(readFileSync(join(PROJECT, 'data/classes.csv'), 'utf8'));
    const byClass = {}; for (const r of rows) (byClass[r.class] ??= []).push(r);
    const all = [], seen = new Set(), t0 = Date.now();
    for (const [cls, models] of Object.entries(byClass)) {
      const base = Math.floor(perClass / models.length), extra = perClass % models.length;   // exactly perClass per class
      for (const [k, row] of models.entries()) {
        const n = base + (k < extra ? 1 : 0); if (!n) continue;
        const spec = specFor(row);
        const views = await renderModel({ model: spec, n, seed, dir: cls });
        for (const v of views) {
          if (seen.has(v.file)) throw new Error('duplicate image id ' + v.file);
          seen.add(v.file);
          all.push({ image_id: v.file.replace('.jpg', ''), path: `${cls}/${v.file}`, class: cls, model: row.model, source: row.source, ...v });
        }
        console.log(`${cls.padEnd(13)} ${row.model.padEnd(34)} ${String(n).padStart(3)} images  (${all.length} total, ${((Date.now() - t0) / 1000).toFixed(0)} s)`);
      }
    }
    const cols = Object.keys(all[0]).filter((k) => k !== 'file');
    writeFileSync(join(OUT_ROOT, 'renders.csv'), [cols.join(','), ...all.map((r) => cols.map((k) => csvCell(r[k])).join(','))].join('\n') + '\n');
    console.log(`DONE: ${all.length} images in ${((Date.now() - t0) / 1000).toFixed(0)} s → ${OUT_ROOT}`);
  } else throw new Error('mode must be "one" or "all"');
} catch (e) {
  failed = true; console.error('FAILED:', e.message);
} finally {
  // ---- 4. always clean up ----
  try { ws?.close(); } catch {}
  try { chrome?.kill?.('SIGKILL'); } catch {}
  try { releaseSlot(); } catch {}
  server.close();
  process.exit(failed ? 1 : 0);
}
