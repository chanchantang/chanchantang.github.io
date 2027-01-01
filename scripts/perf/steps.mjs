// Times single steps of the same scene in two or more builds: node scripts/perf/steps.mjs <folder> <folder> ...
// Options: CUTS=25,125 how much is cut, ROUNDS=3 how often each build plays.
// The builds take turns, and nothing waits for the screen, so this is far steadier than counting frames. It times the processor only.
import { cutMuch, launch, open, PHONE, ready, serve, tame } from './lib.mjs';

const folders = process.argv.slice(2),
  ROUNDS = Number(process.env.ROUNDS ?? 3),
  CUTS = (process.env.CUTS ?? '25,125').split(',').map(Number),
  SLOWER = 4,
  median = (a) => [...a].sort((x, y) => x - y)[a.length >> 1],
  found = new Map();

async function once(folder, cuts) {
  const site = await serve(folder),
    b = await launch();
  try {
    const { page } = await open(b, site.url, PHONE, { before: tame });
    await ready(page);
    await page.evaluate(cutMuch, cuts);
    await page.evaluate(() => {
      for (let i = 0; i < 240; i++) window.kitchen.advance(1 / 60);
      window.kitchen.draw(1 / 60);
    });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: SLOWER });
    const r = await page.evaluate(async () => {
      const k = window.kitchen,
        s = k.sim,
        t = { rest: [], draw: [], step: [] },
        time = (into, f) => {
          const from = performance.now();
          f();
          into.push(performance.now() - from);
        };
      for (let i = 0; i < 70; i++) {
        k.advance(1 / 60);
        time(t.rest, () => k.draw(1 / 60));
        if (i % 10 === 9) await new Promise(requestAnimationFrame);
      }
      for (let i = 0; i < 90; i++) {
        const p = s.piecesOf('tomato')[0];
        if (i % 15 === 0) s.physics.nudge(p.body, [0, 0, 5], [1, 1, 0]);
        time(t.step, () => k.advance(1 / 60));
        time(t.draw, () => k.draw(1 / 60));
        if (i % 10 === 9) await new Promise(requestAnimationFrame);
      }
      return { ...t, pieces: k.report().pieces, calls: k.renderer.info.render.calls };
    });
    return r;
  } finally {
    await b.close();
    site.close();
  }
}
for (const cuts of CUTS)
  for (let i = 0; i < ROUNDS; i++)
    for (const f of folders) {
      const r = await once(f, cuts),
        key = `${cuts} cuts, ${f.split(/[\\/]/).pop()}`,
        all = found.get(key) ?? found.set(key, { rest: [], draw: [], step: [] }).get(key);
      for (const n of ['rest', 'draw', 'step']) all[n].push(median(r[n]));
      Object.assign(all, { pieces: r.pieces, calls: r.calls });
    }
const show = (a) => `${median(a).toFixed(1)} (${a.map((v) => v.toFixed(0)).join(' ')})`;
console.log(`milliseconds at ${SLOWER}x slower: the median of ${ROUNDS} runs (each run)`);
for (const [key, r] of found)
  console.log(
    `${key.padEnd(22)} ${r.pieces} pieces, ${r.calls} draw calls; draw at rest ${show(r.rest)}, draw while one hops ${show(r.draw)}, a frame of physics ${show(r.step)}`,
  );
