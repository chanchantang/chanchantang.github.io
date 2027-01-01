// Measures a finished build: node scripts/perf/measure.mjs [folder] [scenario ...]
// Without a scenario it runs them all. Close other programs first, and compare two builds only on the same computer.
// The slowed processor stands in for a phone's. It says nothing about a phone's graphics, heat or battery.
import { cutMuch, DESK, launch, open, PHONE, ready, serve } from './lib.mjs';

const [folder = 'dist', ...wanted] = process.argv.slice(2),
  site = await serve(folder),
  say = (what, facts) => console.log(`${what.padEnd(46)} ${JSON.stringify(facts)}`),
  median = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];

/** Runs in the page, before anything else: counts what is sent to the graphics card, by drawing pass. */
const countDrawing = () => {
  const proto = WebGL2RenderingContext.prototype,
    w = (window.work = { on: false, pass: 'main', calls: {}, triangles: 0, upload: 0 });
  const watch = (name, see) => {
    const real = proto[name];
    proto[name] = function (...a) {
      if (w.on) see(a);
      return real.apply(this, a);
    };
  };
  const draw = (count) => {
    w.calls[w.pass] = (w.calls[w.pass] ?? 0) + 1;
    w.triangles += count / 3;
  };
  watch('drawElements', (a) => draw(a[1]));
  watch('drawArrays', (a) => draw(a[2]));
  watch('drawElementsInstanced', (a) => draw(a[1] * a[4]));
  watch('drawArraysInstanced', (a) => draw(a[2] * a[3]));
  watch('bufferSubData', (a) => (w.upload += a[4] ? a[4] * a[2].BYTES_PER_ELEMENT : a[2].byteLength));
  const extension = proto.getExtension;
  proto.getExtension = function (name) {
    const e = extension.call(this, name);
    if (name !== 'WEBGL_multi_draw' || !e || e.counted) return e;
    for (const f of ['multiDrawElementsWEBGL', 'multiDrawArraysWEBGL']) {
      const real = e[f].bind(e),
        elements = f === 'multiDrawElementsWEBGL';
      e[f] = (...a) => {
        if (w.on) draw(a[elements ? 1 : 3].slice(0, a[elements ? 6 : 5]).reduce((s, n) => s + n, 0));
        return real(...a);
      };
    }
    e.counted = true;
    return e;
  };
};
/** Runs in the page: times the kitchen's own work. */
const meter = () => {
  const k = window.kitchen,
    t = (window.took = { frames: 0, draws: 0, ticks: [], gaps: [], advance: 0, draw: 0, pick: 0, last: 0 });
  const time = (o, name, into) => {
    const real = o[name];
    o[name] = function (...a) {
      const from = performance.now();
      try {
        return real.apply(this, a);
      } finally {
        t[into] += performance.now() - from;
      }
    };
  };
  time(k, 'advance', 'advance');
  time(k, 'draw', 'draw');
  time(k.sim, 'pick', 'pick');
  const draw = k.draw;
  k.draw = function (...a) {
    const now = performance.now();
    if (t.last) t.gaps.push(now - t.last);
    t.last = now;
    t.draws++;
    return draw.apply(this, a);
  };
  const tick = k.tick;
  k.tick = (now) => {
    const from = performance.now();
    tick(now);
    t.ticks.push(performance.now() - from);
  };
  const pass = (o, name, label) => {
    const real = o[name];
    o[name] = function (...a) {
      const was = window.work?.pass;
      if (window.work) window.work.pass = label;
      try {
        return real.apply(this, a);
      } finally {
        if (window.work) window.work.pass = was;
      }
    };
  };
  pass(k.stage, 'updateContact', 'contact');
  pass(k.renderer.shadowMap, 'render', 'shadow');
};
/** One reading of a running kitchen over a while. */
const read = (page, ms = 3000) =>
  page.evaluate(async (ms) => {
    const t = window.took,
      w = window.work,
      k = window.kitchen;
    Object.assign(t, { draws: 0, ticks: [], gaps: [], advance: 0, draw: 0, pick: 0, last: 0 });
    if (w) Object.assign(w, { on: true, calls: {}, triangles: 0, upload: 0 });
    const from = performance.now();
    await new Promise((go) => setTimeout(go, ms));
    const s = (performance.now() - from) / 1000,
      n = t.draws || 1,
      sorted = t.gaps.sort((a, b) => a - b),
      one = (v) => +v.toFixed(1);
    if (w) w.on = false;
    return {
      'draws/s': Math.round(t.draws / s),
      'p95 gap ms': one(sorted[Math.floor(sorted.length * 0.95)] ?? 0),
      'busy ms/s': Math.round(t.ticks.reduce((a, b) => a + b, 0) / s),
      'advance ms': one(t.advance / n),
      'draw ms': one(t.draw / n),
      ...(t.pick / n > 0.05 ? { 'pick ms': one(t.pick / n) } : {}),
      ...(w
        ? {
            calls: Object.fromEntries(Object.entries(w.calls).map(([p, c]) => [p, one(c / n)])),
            'calls/s': Math.round(Object.values(w.calls).reduce((a, b) => a + b, 0) / s),
            'triangles/s': Math.round(w.triangles / s),
            'upload KB/s': Math.round(w.upload / 1024 / s),
          }
        : {}),
      pieces: k.sim.pieces.size,
      awake: k.sim.awake,
      level: `${k.report().quality}/${k.report().effort ?? '-'}`,
    };
  }, ms);

async function visit(device, work, options) {
  const b = await launch();
  try {
    const o = await open(b, site.url, device, options);
    await ready(o.page);
    await work(o);
    if (o.errors.length) say('ERRORS', o.errors);
  } finally {
    await b.close();
  }
}
const toBoard = (page, x, y) =>
  page.evaluate(([x, y]) => window.kitchen.toScreen(x, y), [x, y]).then((at) => page.mouse.move(...at, { steps: 2 }));

const scenarios = {
  async idle() {
    for (const [name, device] of [
      ['phone', PHONE],
      ['desktop', DESK],
    ])
      await visit(
        device,
        async ({ page, slow }) => {
          await page.evaluate(meter);
          await slow(4);
          await page.waitForTimeout(2000);
          say(`${name}, idle, processor 4x slower`, await read(page, 4000));
        },
        { before: countDrawing },
      );
  },
  async hover() {
    await visit(DESK, async ({ page, slow }) => {
      await page.evaluate(meter);
      await slow(4);
      for (const [name, x, y] of [
        ['bare board', -1.05, 0.25],
        ['tomato', 1.25, 2.05],
      ]) {
        await toBoard(page, x, y);
        await page.waitForTimeout(1200);
        say(`desktop, mouse resting on ${name}, 4x slower`, await read(page));
      }
      // never quite still, so every frame has to look again
      const still = setInterval(() => void toBoard(page, -1.05 + Math.random() * 0.1, 0.25).catch(() => {}), 60);
      await page.waitForTimeout(500);
      say('desktop, mouse moving over bare board, 4x', await read(page));
      clearInterval(still);
    });
  },
  async pieces() {
    for (const [cuts, rates] of [
      [25, [4, 6]],
      [125, [4, 6]],
    ])
      await visit(
        PHONE,
        async ({ page, slow }) => {
          await page.evaluate(cutMuch, cuts);
          await page.evaluate(meter);
          await page.waitForTimeout(2500);
          for (const rate of rates) {
            await slow(rate);
            await page.waitForTimeout(600);
            say(`phone, much cut, at rest, ${rate}x slower`, await read(page));
            // while one piece moves nothing may be skipped: this is what play feels like
            await page.evaluate(() => {
              const k = window.kitchen,
                s = k.sim;
              window.stirring = setInterval(() => {
                const p = s.piecesOf('tomato')[0];
                s.physics.nudge(p.body, [0, 0, 5], [1, 1, 0]);
              }, 250);
            });
            say(`phone, much cut, one piece hopping, ${rate}x`, await read(page));
            await page.evaluate(() => clearInterval(window.stirring));
            await slow(1);
            await page.waitForTimeout(1500);
          }
        },
        { before: countDrawing },
      );
  },
  async load() {
    const fast = { latency: 60, downloadThroughput: 9e6 / 8, uploadThroughput: 3e6 / 8 },
      slow = { latency: 150, downloadThroughput: 1.6e6 / 8, uploadThroughput: 0.75e6 / 8 },
      before = () => {
        const p = (window.seen = { lcp: 0, shift: 0, long: [] });
        new PerformanceObserver((l) => {
          for (const e of l.getEntries()) p.lcp = Math.round(e.startTime);
        }).observe({ type: 'largest-contentful-paint', buffered: true });
        new PerformanceObserver((l) => {
          for (const e of l.getEntries()) if (!e.hadRecentInput) p.shift += e.value;
        }).observe({ type: 'layout-shift', buffered: true });
        // a heartbeat, because the browser's own list of long tasks leaves some out, among them the longest one
        let last = performance.now();
        setInterval(() => {
          const now = performance.now();
          if (now - last > 50) p.long.push(Math.round(now - last));
          last = now;
        }, 4);
        new MutationObserver(() => {
          if (document.body?.dataset.kitchen === 'ready') p.ready ??= Math.round(performance.now());
        }).observe(document, { subtree: true, attributes: true, attributeFilter: ['data-kitchen'] });
      };
    for (const [name, device, cpu, net, times] of [
      ['desktop', DESK, 1, null, 5],
      ['phone, 4x slower, fast 4G', PHONE, 4, fast, 5],
      ['phone, 6x slower, slow 4G', PHONE, 6, slow, 3],
    ]) {
      const runs = [];
      for (let i = 0; i < times; i++) {
        const b = await launch();
        try {
          const { page, cdp } = await open(b, site.url, device, { cpu, net, before, path: '/404.html' }),
            got = new Map();
          cdp.on('Network.loadingFinished', (e) => got.set(e.requestId, e.encodedDataLength));
          await page.goto('/?seed=7');
          await ready(page);
          const early = [...got.values()].reduce((a, v) => a + v, 0);
          await page.waitForTimeout(1500);
          const s = await page.evaluate(() => window.seen);
          runs.push({
            'LCP ms': s.lcp,
            'ready ms': s.ready,
            'longest freeze ms': Math.max(0, ...s.long),
            'blocking ms': s.long.reduce((a, d) => a + Math.max(0, d - 50), 0),
            shift: +s.shift.toFixed(3),
            'KB before ready': Math.round(early / 1024),
          });
        } finally {
          await b.close();
        }
      }
      say(
        `load, ${name}, median of ${times}`,
        Object.fromEntries(Object.keys(runs[0]).map((k) => [k, median(runs.map((r) => r[k]))])),
      );
    }
  },
  async rotate() {
    const all = [];
    for (let i = 0; i < 3; i++)
      await visit(
        PHONE,
        async ({ page, slow }) => {
          const asked = [];
          page.on('request', (r) => asked.push(r.url().split('/').pop()));
          await slow(4);
          await page.waitForTimeout(800);
          await page.evaluate(() => (window.long = []));
          await page.setViewportSize({ width: 839, height: 412 });
          await page.waitForFunction(() => window.kitchen.report().layout === 'desktop', null, { timeout: 15_000 });
          await page.waitForTimeout(2500);
          all.push([await page.evaluate(() => Math.max(0, ...window.long)), asked]);
        },
        {
          before: () => {
            window.long = [];
            new PerformanceObserver((l) => {
              for (const e of l.getEntries()) window.long.push(Math.round(e.duration));
            }).observe({ type: 'longtask' });
          },
        },
      );
    say('phone turned on its side, 4x, median of 3', {
      'longest task ms': median(all.map((a) => a[0])),
      asked: all[0][1],
    });
  },
  /** A screen that refreshes 30 times a second, such as an iPhone saving its battery, in front of a quick graphics card. */
  async half() {
    await visit(
      PHONE,
      async ({ page }) => {
        for (const s of [0, 6, 6, 8]) {
          await page.waitForTimeout(s * 1000);
          say(
            'phone with a 30 Hz screen',
            await page.evaluate(() => ({
              quality: window.kitchen.report().quality,
              width: window.kitchen.canvas.width,
            })),
          );
        }
      },
      {
        before: () => {
          const real = window.requestAnimationFrame.bind(window);
          window.requestAnimationFrame = (f) => real(() => real(f));
        },
      },
    );
  },
  /** Far too slow with far too many pieces, and allowed to give up. The kitchen should still be there at the end. */
  async endure() {
    const rate = Number(process.env.SLOWER ?? 6);
    await visit(PHONE, async ({ page, slow }) => {
      await page.evaluate(cutMuch, 125);
      await page.evaluate(() => (window.kitchen.options.patient = false));
      await slow(rate);
      for (const s of [0, 6, 6, 8]) {
        await page.waitForTimeout(s * 1000);
        say(
          `phone, much cut, ${rate}x slower, may give up`,
          await page.evaluate(() => {
            const r = window.kitchen.report();
            return { state: document.body.dataset.kitchen, pieces: r.pieces, quality: r.quality, effort: r.effort };
          }),
        );
      }
    });
  },
  async taps() {
    await visit(
      PHONE,
      async ({ page, slow }) => {
        await slow(4);
        await page.waitForTimeout(800);
        const out = {};
        for (const f of ['tomato', 'cheese', 'eggplant', 'carrot', 'scallion']) {
          const at = await page.evaluate((f) => {
            const k = window.kitchen,
              m = k.simulation.middleOf(f);
            window.events = [];
            k.simulation.opened.add(f);
            return k.toScreen(...m);
          }, f);
          await page.touchscreen.tap(...at);
          await page.waitForTimeout(1500);
          out[f] = await page.evaluate(() => Math.max(0, ...window.events));
        }
        say('phone, slowest event of a tap, ms, 4x', out);
      },
      {
        before: () => {
          window.events = [];
          new PerformanceObserver((l) => {
            for (const e of l.getEntries()) if (e.interactionId) window.events.push(Math.round(e.duration));
          }).observe({ type: 'event', durationThreshold: 16, buffered: true });
        },
      },
    );
  },
  async memory() {
    await visit(DESK, async ({ page, cdp }) => {
      const look = async (when) => {
        await page.evaluate(() => window.kitchen.draw(0));
        await cdp.send('HeapProfiler.collectGarbage');
        const { usedSize } = await cdp.send('Runtime.getHeapUsage'),
          rest = await page.evaluate(() => {
            const i = window.kitchen.renderer.info;
            return { geometries: i.memory.geometries, textures: i.memory.textures, programs: i.programs.length };
          });
        say(`memory, ${when}`, { 'heap MB': +(usedSize / 1048576).toFixed(1), ...rest });
      };
      await look('at the start');
      for (let r = 1; r <= 6; r++) {
        await page.evaluate(cutMuch, 20);
        await page.evaluate(() => {
          window.kitchen.draw(0);
          window.kitchen.reset();
        });
        await page.waitForTimeout(300);
        if (r % 3 === 0) await look(`after ${r} rounds of 20 cuts`);
      }
      for (let r = 1; r <= 6; r++) {
        await page.setViewportSize(r % 2 ? { width: 600, height: 900 } : { width: 1440, height: 900 });
        await page.waitForTimeout(1200);
        if (r % 2 === 0) await look(`after ${r} turns of the screen`);
      }
    });
  },
};
try {
  for (const name of wanted.length ? wanted : Object.keys(scenarios)) {
    if (!scenarios[name]) throw new Error(`no scenario ${name}. There are: ${Object.keys(scenarios).join(', ')}`);
    await scenarios[name]();
  }
} finally {
  site.close();
}
