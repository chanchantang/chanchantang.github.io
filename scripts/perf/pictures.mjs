// Compares how two finished builds look: node scripts/perf/pictures.mjs <folder before> <folder after>
// Both play the same seeded scene step by step, so the pictures should match exactly. Ones that differ are saved in .cache/perf/.
import { mkdirSync, writeFileSync } from 'node:fs';
import { cutMuch, DESK, launch, open, PHONE, ready, serve } from './lib.mjs';

const keep = process.argv.includes('--keep'), // saves every picture, also the ones that match
  [before, after] = process.argv.slice(2).filter((a) => a !== '--keep'),
  LOUD = 12, // a colour this many steps (of 255) away is a change someone could see
  MOST = 0.0005; // the share of such pixels that still counts as the same picture
if (!after) throw new Error('name two folders: the build before and the build after');

/** Runs before the page: the same chances every time, and the kitchen stops before it plays a single frame by itself. */
const tame = () => {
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
/** Plays one scene and hands back a picture of each moment. */
async function play(folder, device) {
  const site = await serve(folder),
    b = await launch(),
    shots = [];
  try {
    const { page, errors } = await open(b, site.url, device, { before: tame });
    await ready(page);
    // from here on only this script moves time
    await page.evaluate(() => {
      const k = window.kitchen;
      if (!window.tamed || k.sim.time > 0) throw new Error('the kitchen already played by itself');
      window.go = (seconds) => {
        for (let i = 0; i < Math.round(seconds * 60); i++) {
          k.advance(1 / 60);
          k.draw(1 / 60, false); // as in play: shadows that did not change are not drawn again
        }
        k.sim.pendingOpen = null;
        return k.canvas.toDataURL();
      };
    });
    const go = async (name, seconds) => shots.push([name, await page.evaluate((s) => window.go(s), seconds)]),
      point = async (x, y) => {
        await page.mouse.move(...(await page.evaluate(([x, y]) => window.kitchen.toScreen(x, y), [x, y])));
        await page.waitForTimeout(50);
      },
      press = (food) =>
        page.evaluate((f) => {
          const s = window.kitchen.sim,
            p = s.piecesOf(f)[0];
          s.opened.add(f);
          s.forceCatch = false;
          s.press(p ? { on: 'food', piece: p, at: p.p } : { on: 'fish', at: s.fish.p });
        }, food);
    await go('untouched', 0.5);
    for (const i of [1, 2, 3]) await go(`breathing ${i}`, 0.5);
    await go('tail flick', 9);
    if (device === DESK) {
      await point(1.25, 2.05);
      await go('mouse on tomato', 0.7);
      await point(-1.05, 0.25);
      await go('mouse on board', 0.7);
      await point(-7.25, 1.45);
      await go('mouse on radio', 0.7);
      await page.evaluate(() => {
        window.kitchen.pointer = null;
        window.kitchen.held = false;
      });
      await go('mouse gone', 1);
    }
    for (const f of ['tomato', 'cheese', 'eggplant', 'carrot', 'scallion']) {
      await press(f);
      await go(`${f} falling apart`, 0.25);
      await go(`${f} cut`, 1.6);
    }
    await press('fish');
    await go('fish leaping', 0.2);
    await go('fish in the air', 0.15);
    await go('fish back', 2.5);
    await page.evaluate(cutMuch, 30);
    await go('much cut', 2.5);
    // blows straight on the wood, whatever lies there by now
    const wear = (blows) =>
      page.evaluate((n) => {
        for (let i = 0; i < n; i++) window.kitchen.sim.strain([-1.05, 0.25, 0], 20);
        return !!window.kitchen.sim.broken;
      }, blows);
    await wear(14);
    await go('board worn', 0.3);
    if (!(await wear(60))) throw new Error('the board did not break');
    await go('board breaking', 0.02);
    await go('board broken', 2.5);
    await page.evaluate(() => {
      window.kitchen.reset();
    });
    await go('fresh food falling', 0.45);
    await go('fresh food', 2);
    if (errors.length) throw new Error(`errors in ${folder}: ${errors.join('; ')}`);
    return shots;
  } finally {
    await b.close();
    site.close();
  }
}

const b = await launch(),
  judge = await b.newPage();
let worse = 0;
mkdirSync('.cache/perf', { recursive: true });
try {
  const plays = await Promise.all(
    [
      ['desktop', DESK],
      ['phone', PHONE],
    ].map(async ([name, device]) => [name, ...(await Promise.all([play(before, device), play(after, device)]))]),
  );
  for (const [name, old, now] of plays) {
    for (const [i, [what, a]] of old.entries()) {
      const [, c] = now[i],
        r = await judge.evaluate(
          async ([a, c, loud]) => {
            const pixels = async (url) => {
                const p = new Image();
                p.src = url;
                await p.decode();
                const t = new OffscreenCanvas(p.width, p.height).getContext('2d');
                t.drawImage(p, 0, 0);
                return t.getImageData(0, 0, p.width, p.height);
              },
              [x, y] = [await pixels(a), await pixels(c)];
            if (x.width !== y.width || x.height !== y.height) return { share: 1, most: 255 };
            let far = 0,
              most = 0;
            for (let i = 0; i < x.data.length; i += 4) {
              const d = Math.max(...[0, 1, 2].map((e) => Math.abs(x.data[i + e] - y.data[i + e])));
              most = Math.max(most, d);
              if (d > loud) far++;
            }
            return { share: far / (x.data.length / 4), most };
          },
          [a, c, LOUD],
        );
      const ok = r.share <= MOST;
      if (!ok) worse++;
      console.log(
        `${ok ? 'same     ' : 'DIFFERENT'} ${name}, ${what}: ${(r.share * 100).toFixed(3)}% of pixels differ, by at most ${r.most}`,
      );
      if (!ok || keep)
        for (const [side, url] of [
          ['before', a],
          ['after', c],
        ])
          writeFileSync(
            `.cache/perf/${name}-${what.replaceAll(' ', '-')}-${side}.png`,
            Buffer.from(url.split(',')[1], 'base64'),
          );
    }
  }
} finally {
  await b.close();
}
console.log(worse ? `${worse} pictures differ: see .cache/perf/` : 'every picture is the same');
process.exitCode = worse ? 1 : 0;
