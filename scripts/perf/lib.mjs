// Shared by measure.mjs and pictures.mjs: serves a finished build, opens it in a silent Edge, and reaches into the kitchen.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { chromium, devices } from '@playwright/test';

const TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.pdf': 'application/pdf',
};
const ZIPPED = ['.html', '.js', '.css', '.json', '.svg'];

/** Serves a folder on a free port, compressing what GitHub Pages compresses, so downloads weigh what they weigh in public. */
export async function serve(folder) {
  const root = resolve(folder),
    kept = new Map(),
    server = createServer((q, r) => {
      let path = normalize(decodeURI(q.url.split('?')[0]));
      if (/[\\/]$/.test(path)) path = join(path, 'index.html');
      const file = join(root, path),
        type = extname(file);
      if (!file.startsWith(root) || !existsSync(file) || statSync(file).isDirectory()) {
        r.writeHead(404).end();
        return;
      }
      let body = kept.get(file);
      if (!body) kept.set(file, (body = ZIPPED.includes(type) ? gzipSync(readFileSync(file)) : readFileSync(file)));
      r.writeHead(200, {
        'Content-Type': TYPES[type] ?? 'application/octet-stream',
        'Cache-Control': 'max-age=600',
        'Content-Length': body.length,
        ...(ZIPPED.includes(type) ? { 'Content-Encoding': 'gzip' } : {}),
      }).end(body);
    });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  return { url: `http://127.0.0.1:${server.address().port}`, close: () => server.close() };
}

export const PHONE = { ...devices['Pixel 7'] };
delete PHONE.defaultBrowserType;
export const DESK = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 };

/** A new browser each time, because one that has been here before keeps the compiled graphics programs. Always silent. */
export const launch = () =>
  chromium.launch({
    channel: 'msedge',
    args: ['--mute-audio', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-gpu-shader-disk-cache'],
  });

export async function open(browser, url, device, { cpu = 1, net, path = '/?inspect&seed=7', before } = {}) {
  const context = await browser.newContext({ ...device, baseURL: url }),
    page = await context.newPage(),
    cdp = await context.newCDPSession(page),
    errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  if (before) await page.addInitScript(before);
  await cdp.send('Network.enable');
  if (net) await cdp.send('Network.emulateNetworkConditions', { offline: false, ...net });
  const slow = (rate) => cdp.send('Emulation.setCPUThrottlingRate', { rate });
  await slow(cpu);
  await page.goto(path);
  return { page, cdp, slow, errors };
}
export const ready = (page) =>
  page.waitForFunction(() => document.body.dataset.kitchen === 'ready', null, { timeout: 90_000 });

/** Runs before the page: the same chances every time, and the kitchen stops before it plays a single frame by itself. */
export const tame = () => {
  let s = 12345;
  Math.random = () => (s = (s * 16807) % 2147483647) / 2147483647;
  new MutationObserver(() => {
    const k = window.kitchen;
    if (document.body?.dataset.kitchen !== 'ready' || !k || window.tamed) return;
    window.tamed = true;
    k.running = false;
    cancelAnimationFrame(k.frame);
  }).observe(document, { subtree: true, attributes: true, attributeFilter: ['data-kitchen'] });
};
/** Runs in the page: cuts food into many pieces through the simulation, without opening a tray. */
export const cutMuch = async (cuts) => {
  const s = window.kitchen.simulation,
    ids = ['tomato', 'cheese', 'eggplant', 'carrot', 'scallion'];
  let seed = 3;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  s.forceCatch = false;
  for (const id of ids) s.opened.add(id);
  for (let i = 0; i < cuts; i++) {
    const list = s.piecesOf(ids[i % 5]).sort((a, b) => b.radius - a.radius),
      piece = list[Math.floor(random() * Math.min(6, list.length))];
    if (!piece) continue;
    try {
      s.press({ on: 'food', piece, at: piece.p });
    } catch {
      // a press that would divide nothing can throw; the cut goes on all the same
    }
    for (let j = 0; j < 48; j++) s.step();
    s.events.length = 0;
    if (i % 10 === 9) await new Promise((go) => setTimeout(go));
  }
  s.events.length = 0;
  return s.pieces.size;
};
