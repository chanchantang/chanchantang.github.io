import { type Page } from '@playwright/test';
import { BARE, beside, chop, enter, find, peak, pieces, report, spot, tray, expect, test } from './kitchen';

const tap = async (page: Page, times: number, gap: number): Promise<void> => {
  for (let i = 0; i < times; i++) {
    await page.mouse.down();
    await page.mouse.up();
    await page.waitForTimeout(gap);
  }
};

test('calm cuts leave the screen and the salt still', async ({ page }) => {
  await enter(page);
  await page.mouse.move(...(await spot(page, ...BARE)));
  const seen = Promise.all([peak(page, 'camera', 3000), peak(page, 'salt', 3000)]);
  await tap(page, 5, 520);
  const [camera, salt] = await seen;
  expect(camera).toBe(0);
  expect(salt).toBe(0);
});
test('rapid cuts shake the screen hard and lift the salt', async ({ page }) => {
  await enter(page);
  await page.mouse.move(...(await spot(page, ...BARE)));
  const seen = Promise.all([peak(page, 'camera', 2200), peak(page, 'salt', 2200)]);
  await tap(page, 9, 130);
  const [camera, salt] = await seen;
  expect(camera).toBeGreaterThan(0.35);
  expect(camera).toBeLessThan(1.2);
  expect(salt).toBeGreaterThan(0.6);
});
test('the fish dodges, never opens anything, and calms down again', async ({ page }) => {
  // it may land on food, and a knife that follows it there does cut that food: those pages count as seen here
  await enter(page);
  await page.evaluate(() => {
    const k = window.kitchen.simulation;
    k.forceCatch = false;
    for (const f of ['tomato', 'cheese', 'eggplant', 'carrot', 'scallion'] as const) k.opened.add(f);
  });
  const from = await page.evaluate(() => window.kitchen.simulation.fish!.p);
  let water = 0;
  for (let i = 0; i < 10; i++) {
    await chop(page, 'fish');
    await page.waitForTimeout(150);
    water = Math.max(water, (await report(page)).water);
  }
  const p = await page.evaluate(() => window.kitchen.simulation.fish!.p);
  expect(Math.hypot(p[0] - from[0], p[1] - from[1])).toBeGreaterThan(0.3);
  expect(water).toBeGreaterThan(0);
  expect(water).toBeLessThanOrEqual(60);
  // usually about 1.4 s; the longest of 611 simulated runs took 5.3 s
  await expect.poll(() => page.evaluate(() => window.kitchen.simulation.fish!.state), { timeout: 10_000 }).toBe('calm');
  await expect.poll(async () => (await report(page)).water, { timeout: 2000 }).toBe(0);
  expect(await page.locator('dialog[open]').count()).toBe(0);
});
test('a caught fish opens its own window', async ({ page }) => {
  await enter(page);
  await page.evaluate(() => {
    window.kitchen.simulation.forceCatch = true;
  });
  await chop(page, 'fish');
  await expect(tray(page, 'easter-egg')).toBeVisible();
  expect(await pieces(page, 'fish')).toBeGreaterThan(2);
  await expect(page).not.toHaveURL(/#/);
  const egg = tray(page, 'easter-egg'),
    title = egg.getByRole('heading', { name: 'You caught the fish' }),
    back = egg.getByRole('button', { name: 'Back to the board' });
  await expect(title).toBeInViewport();
  await egg.evaluate((d) => Promise.all(d.getAnimations().map((a) => a.finished)));
  const [a, b] = [(await title.boundingBox())!, (await back.boundingBox())!];
  expect(b.x).toBeGreaterThan(a.x + a.width); // on the right of the title, as in every tray
  expect(Math.abs(a.y + a.height / 2 - (b.y + b.height / 2))).toBeLessThan(20);
  await page.keyboard.press('Escape');
  await expect(egg).toBeHidden();
  await page.goto('/?no-kitchen');
  await page.goto('/?no-kitchen#easter-egg');
  await expect(egg).toBeHidden(); // it has to be earned
});
test('sound plays for cuts, obeys the radio, and is remembered', async ({ page }) => {
  await enter(page);
  expect((await report(page)).sounds).toBe(0);
  await page.mouse.move(...(await spot(page, ...BARE)));
  await tap(page, 1, 300);
  expect((await report(page)).sounds).toBe(1); // one knock on bare board, and nothing else
  const loud = await page.evaluate(async () => {
    const a = window.kitchen.audio as unknown as { context: AudioContext; out: GainNode },
      n = a.context.createAnalyser();
    n.fftSize = 2048;
    a.out.connect(n);
    window.kitchen.audio.play('knock');
    const b = new Float32Array(2048);
    let m = 0;
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, 12));
      n.getFloatTimeDomainData(b);
      for (const v of b) m = Math.max(m, Math.abs(v));
    }
    return m;
  });
  expect(loud).toBeGreaterThan(0.02);
  await page.mouse.click(...(await beside(page, 'radio')));
  await page.waitForTimeout(200);
  expect(await page.evaluate(() => window.kitchen.audio.muted)).toBe(true);
  await enter(page);
  expect(await page.evaluate(() => window.kitchen.audio.muted)).toBe(true);
  await expect(page.locator('[data-prop=sound]')).toHaveAttribute('aria-pressed', 'false');
});
test('spam cutting never stacks more than 10 sounds', async ({ page }) => {
  await enter(page);
  await page.mouse.move(...(await spot(page, 4.1, -1.85)));
  let most = 0;
  for (let i = 0; i < 20; i++) {
    await page.mouse.down();
    await page.mouse.up();
    await page.waitForTimeout(80);
    most = Math.max(most, (await report(page)).voices);
  }
  expect(most).toBeGreaterThan(1); // they do overlap
  expect(most).toBeLessThanOrEqual(10);
  const crowd = await page.evaluate(async () => {
    const a = window.kitchen.audio;
    for (let i = 0; i < 30; i++) a.play('knock', { gain: 0.3 + 0.02 * i });
    await new Promise((r) => setTimeout(r, 60));
    return a.voiceCount;
  });
  expect(crowd).toBe(10); // thirty at the very same moment
});
test('food keeps the board quiet unless the fish gets away, and a hidden tab leaves nothing half played', async ({
  page,
}) => {
  await enter(page);
  await page.evaluate(() => {
    const a = window.kitchen.audio,
      play = a.play.bind(a) as (n: string, o?: object) => void,
      w = window as unknown as { heard: string[] };
    w.heard = [];
    a.play = (n: string, o?: object): void => {
      w.heard.push(n);
      play(n, o);
    };
  });
  const heard = (): Promise<string[]> =>
    page.evaluate(() => (window as unknown as { heard: string[] }).heard.splice(0).filter((n) => n !== 'slap'));
  const strike = async (caught: boolean): Promise<void> => {
    await page.evaluate((c) => {
      window.kitchen.simulation.forceCatch = c;
    }, caught);
    await chop(page, 'fish');
    await page.waitForTimeout(500);
  };
  await strike(false);
  expect(await heard()).toEqual(['knock']); // it got away, and the knife hit the board
  await page.waitForTimeout(1500);
  await chop(page, 'eggplant');
  await page.waitForTimeout(100); // the stroke begins with the next frame
  const cutShort = await page.evaluate(
    () =>
      (window.kitchen.audio as unknown as { voices: { until: number; from: number }[] }).voices.filter(
        (v) => v.until <= v.from,
      ).length,
  );
  expect(await heard()).toEqual(Array(6).fill('soft')); // six slices and no board
  expect(cutShort).toBe(0);
  const after = await page.evaluate(async () => {
    const a = window.kitchen.audio as unknown as { context: AudioContext; suspend(): void; resume(): void };
    (window as unknown as { heard: string[] }).heard.length = 0;
    window.kitchen.pause(); // as when the tab is hidden: the kitchen stops, and then its sound
    a.suspend();
    await new Promise((r) => setTimeout(r, 400));
    const asleep = a.context.state;
    a.resume();
    await new Promise((r) => setTimeout(r, 200));
    return {
      asleep,
      awake: a.context.state,
      voices: window.kitchen.audio.voiceCount,
      asked: [...(window as unknown as { heard: string[] }).heard],
    };
  });
  expect(after).toEqual({ asleep: 'suspended', awake: 'running', voices: 0, asked: [] });
});
test('leaving the kitchen puts the knife down', async ({ page }) => {
  await enter(page);
  await page.mouse.move(700, 450);
  await page.waitForTimeout(400);
  const tilt = (): Promise<number> => page.evaluate(() => (window.kitchen as unknown as { present: number }).present);
  expect(await tilt()).toBe(1);
  await page.locator('.kitchen canvas').dispatchEvent('pointerleave', { pointerType: 'mouse' });
  await page.waitForTimeout(600);
  expect(await tilt()).toBe(0);
});
test('stays smooth with everything diced', async ({ page }) => {
  await enter(page);
  await page.evaluate(() => {
    const s = window.kitchen.simulation;
    for (const f of ['tomato', 'cheese', 'eggplant', 'carrot', 'scallion'] as const) s.opened.add(f);
  });
  for (let r = 0; r < 3; r++)
    for (const f of ['tomato', 'cheese', 'eggplant', 'carrot', 'scallion'] as const) {
      await chop(page, f);
      await page.waitForTimeout(260);
    }
  const ms = await page.evaluate(
    () =>
      new Promise<number>((done) => {
        const a: number[] = [];
        let t = performance.now();
        const f = (n: number): void => {
          a.push(n - t);
          t = n;
          if (a.length < 90) requestAnimationFrame(f);
          else done(a.sort((x, y) => x - y)[80]!);
        };
        requestAnimationFrame(f);
      }),
  );
  const all = await report(page);
  console.log(
    `${all.pieces} pieces, 90th percentile frame ${ms.toFixed(1)} ms, quality level ${all.quality}, ${all.calls} draw calls`,
  );
  expect(all.pieces).toBeGreaterThan(50);
  expect(ms).toBeLessThan(40);
});
test('the knife does not turn by itself after a cut', async ({ page }) => {
  await enter(page);
  await page.evaluate(() => {
    for (const f of ['carrot', 'tomato'] as const) window.kitchen.simulation.opened.add(f);
  });
  const yaw = (): Promise<number> => page.evaluate(() => (window.kitchen as unknown as { overYaw: number }).overYaw);
  for (const f of ['carrot', 'tomato'] as const) {
    await chop(page, f);
    await page.waitForTimeout(900);
    const a = await yaw();
    await page.waitForTimeout(900);
    expect(Math.abs((await yaw()) - a)).toBeLessThan(1);
  }
});
test('turning the screen again and again leaves nothing behind', async ({ page }) => {
  await enter(page);
  await page.waitForTimeout(1500);
  const shapes = (): Promise<number> =>
      page.evaluate(
        () =>
          (window.kitchen as unknown as { renderer: { info: { memory: { geometries: number } } } }).renderer.info.memory
            .geometries,
      ),
    before = await shapes();
  for (let i = 0; i < 4; i++) {
    await page.setViewportSize({ width: 500, height: 900 });
    await page.waitForTimeout(400);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForTimeout(400);
  }
  expect(await shapes()).toBeLessThanOrEqual(before + 2);
});
test('spam clicking throws salt over the rim of its dish, and starting fresh wipes it up', async ({ page }) => {
  await enter(page);
  await page.mouse.move(...(await spot(page, ...BARE)));
  await tap(page, 14, 90);
  await page.waitForTimeout(700);
  const spilled = (await report(page)).salt;
  expect(spilled).toBeGreaterThan(15);
  await page.waitForTimeout(500);
  expect((await report(page)).salt).toBe(spilled);
  await page.mouse.click(...(await beside(page, 'bowl')));
  await page.waitForTimeout(300);
  expect((await report(page)).salt).toBe(0);
});
test('the right button does nothing: the knife keeps its angle', async ({ page }) => {
  await enter(page);
  const yaw = (): Promise<number> => page.evaluate(() => (window.kitchen as unknown as { overYaw: number }).overYaw),
    [x, y] = await spot(page, ...BARE);
  await page.mouse.move(x, y);
  await page.waitForTimeout(500);
  const a = await yaw();
  await page.mouse.down({ button: 'right' });
  await page.waitForTimeout(600);
  await page.mouse.move(x + 30, y, { steps: 4 });
  await page.mouse.move(x, y, { steps: 4 });
  await page.mouse.up({ button: 'right' });
  await page.waitForTimeout(400);
  expect(Math.abs((await yaw()) - a)).toBeLessThan(1);
  expect(await page.evaluate(() => window.kitchen.simulation.chop)).toBeNull();
});
test('the plate behind a window is there before the first window opens', async ({ page }) => {
  const got: string[] = [];
  page.on('requestfinished', (r) => got.push(new URL(r.url()).pathname));
  await enter(page);
  await page.waitForLoadState('networkidle');
  expect(got).toContain('/kitchen/tray.webp');
  expect(await page.locator('dialog[open]').count()).toBe(0);
  const before = got.length;
  await chop(page, 'eggplant');
  await expect(tray(page, 'projects')).toBeVisible();
  expect(got.slice(before).filter((u) => u.startsWith('/kitchen/'))).toEqual([]); // nothing is still on its way when it opens
});
test('the pictures on the trays load after the kitchen, and with the plain menu too', async ({ page }) => {
  const loaded = (): Promise<boolean> =>
    page.locator('.tray .garnish').evaluateAll((all) => all.every((i) => (i as HTMLImageElement).naturalWidth > 0));
  await enter(page);
  await expect.poll(loaded).toBe(true);
  const [kitchen, trays] = await page.evaluate(() => {
    const all = performance.getEntriesByType('resource') as PerformanceResourceTiming[],
      of = (what: RegExp): PerformanceResourceTiming[] => all.filter((r) => what.test(r.name));
    return [
      Math.max(...of(/\.pack$/).map((r) => r.responseEnd)),
      Math.min(...of(/garnish/).map((r) => r.startTime)),
    ] as const;
  });
  expect(trays).toBeGreaterThan(kitchen);
  await page.goto('/?no-kitchen');
  await expect.poll(loaded).toBe(true);
});
test('a kitchen that gives up hands its graphics memory back', async ({ page }) => {
  await enter(page);
  const said: string[] = [];
  page.on('pageerror', (e) => said.push(e.message));
  await page.evaluate(() => {
    window.kitchen.destroy();
  });
  await expect
    .poll(() =>
      page.evaluate(() =>
        document.querySelector<HTMLCanvasElement>('.kitchen canvas')!.getContext('webgl2')!.isContextLost(),
      ),
    )
    .toBe(true);
  await page.waitForTimeout(300);
  expect(said).toEqual([]);
});
test('a kitchen that crawls sheds crumbs before it gives up, and only then shows the plain menu', async ({ page }) => {
  await enter(page);
  await page.evaluate(() => {
    const k = window.kitchen as unknown as {
      options: { patient: boolean };
      draw: (dt: number, whole?: boolean) => void;
      sim: { tidy: () => boolean };
    };
    // as on a hopeless device: every frame takes a tenth of a second
    const draw = k.draw.bind(k),
      tidy = k.sim.tidy.bind(k.sim);
    k.draw = (...a) => {
      draw(...a);
      for (const until = performance.now() + 105; performance.now() < until;);
    };
    k.sim.tidy = () => {
      document.body.dataset.tidied = document.body.dataset.kitchen;
      return tidy();
    };
    k.options.patient = false;
  });
  await expect(page.locator('body')).toHaveAttribute('data-kitchen', 'failed', { timeout: 15_000 });
  expect(await page.evaluate(() => document.body.dataset.tidied)).toBe('ready');
  await expect(page.locator('.menu').getByRole('link', { name: 'About me' })).toBeVisible();
});
test('no drawing goes without shadows when the sharpness changes, however seldom they are drawn', async ({ page }) => {
  await enter(page);
  const there = await page.evaluate(() => {
    const k = window.kitchen as unknown as {
      pause: () => void;
      draw: (dt: number, whole?: boolean) => void;
      refocus: () => void;
      governor: { effort: number };
      running: boolean;
      drawn: number;
      sun: { shadow: { map: unknown } };
    };
    k.pause();
    k.governor.effort = 2;
    return [10, 11].map((drawn) => {
      k.running = true; // as in play, where the next frame does the drawing
      k.refocus();
      k.running = false;
      k.drawn = drawn;
      k.draw(0, false);
      return !!k.sun.shadow.map;
    });
  });
  expect(there).toEqual([true, true]);
});
test('rests while nothing moves, wakes at once for the mouse, and stands still for those who want no motion', async ({
  page,
}) => {
  await enter(page);
  const drawings = (ms: number): Promise<number> =>
    page.evaluate(async (ms) => {
      const k = window.kitchen,
        from = k.report().drawn,
        t = performance.now();
      await new Promise((r) => setTimeout(r, ms));
      return ((k.report().drawn - from) * 1000) / (performance.now() - t);
    }, ms);
  const settle = (): Promise<void> => page.waitForTimeout(4000); // the food has landed and the screen's own pace is known
  await settle();
  // the tail flicks now and then, and that is worth full speed; so the quietest moment counts
  let rest = Infinity;
  for (let i = 0; i < 6; i++) rest = Math.min(rest, await drawings(400));
  expect(rest).toBeGreaterThan(5); // the fish breathes
  expect(rest).toBeLessThan(36);
  const [x, y] = await spot(page, -1.05, 0.25),
    awake = drawings(700);
  for (let i = 0; i < 20; i++) {
    await page.mouse.move(x + i * 4, y);
    await page.waitForTimeout(25);
  }
  expect(await awake).toBeGreaterThan(rest * 1.3);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await enter(page);
  await settle();
  expect(await drawings(1500)).toBeLessThan(2);
});
test('?perf shows the numbers for trying a real phone', async ({ page }) => {
  await enter(page, '&perf');
  await expect(page.locator('.readout')).toContainText(/drawings a second[\s\S]*screen \d+ Hz/, { timeout: 8000 });
});
test('striking one spot again and again breaks the board, and starting fresh brings a new one', async ({ page }) => {
  await enter(page);
  await page.evaluate(() => {
    window.kitchen.simulation.forceCatch = false;
  }); // the fish may swim under the knife at any time, and catching it opens a tray
  await page.mouse.move(...(await spot(page, ...BARE)));
  await page.waitForTimeout(300);
  const broken = (): Promise<boolean> => page.evaluate(() => !!window.kitchen.simulation.broken);
  await tap(page, 20, 200);
  expect(await broken()).toBe(false);
  await tap(page, 12, 260);
  expect(await broken()).toBe(true);
  await page.waitForTimeout(1500);
  expect(await page.evaluate(() => window.kitchen.simulation.rescues)).toBe(0);
  expect(await page.locator('dialog[open]').count()).toBe(0);
  const n = await pieces(page, 'eggplant');
  await chop(page, 'eggplant');
  await expect(tray(page, 'projects')).toBeVisible();
  expect(await pieces(page, 'eggplant')).toBeGreaterThan(n);
  await page.keyboard.press('Escape');
  await expect(tray(page, 'projects')).toBeHidden(); // it still works on two halves
  await page.mouse.click(...(await beside(page, 'bowl')));
  await page.waitForTimeout(500);
  expect(await broken()).toBe(false);
});
for (const gap of [70, 130])
  test(`spam clicking a fresh board every ${gap} ms opens the page and leaves it open`, async ({ page }) => {
    for (const [food, id] of [
      ['tomato', 'about'],
      ['carrot', 'resume'],
    ] as const) {
      await enter(page);
      await page.mouse.move(...(await find(page, food)));
      await tap(page, Math.ceil(2600 / gap), gap);
      await page.waitForTimeout(300);
      await expect(tray(page, id), `${food} every ${gap} ms`).toBeVisible();
      await page.waitForTimeout(600);
      await page.mouse.click(12, 450);
      await expect(tray(page, id)).toBeHidden();
    }
  });
test('the board fills most of the screen', async ({ page }) => {
  await enter(page);
  const [a, b] = [await spot(page, -6.6, 4.1), await spot(page, 6.6, -4.1)],
    v = page.viewportSize()!;
  expect(((b[0] - a[0]) * (b[1] - a[1])) / (v.width * v.height)).toBeGreaterThan(0.68);
});
test('the knife is put down without spinning', async ({ page }) => {
  await enter(page);
  await page.waitForTimeout(1600);
  await page.evaluate(() => {
    const k = window.kitchen as unknown as {
        moveHand: (dt: number) => void;
        knife: { mesh: { matrix: { elements: number[] } } };
      },
      on = k.moveHand.bind(k),
      log: number[][] = [];
    (window as unknown as { path: number[][] }).path = log;
    k.moveHand = (dt) => {
      on(dt);
      const e = k.knife.mesh.matrix.elements;
      log.push([e[12]!, e[13]!, (Math.atan2(e[5]!, e[4]!) * 180) / Math.PI]);
    };
  });
  const during = async (f: () => Promise<void>): Promise<{ turned: number }> => {
    await page.evaluate(() => {
      (window as unknown as { path: number[][] }).path.length = 0;
    });
    await f();
    const l = await page.evaluate(() => (window as unknown as { path: number[][] }).path);
    let turned = 0;
    for (let i = 1; i < l.length; i++) {
      let a = l[i]![2]! - l[i - 1]![2]!;
      a -= 360 * Math.round(a / 360);
      turned += a;
    }
    return { turned: Math.abs(turned) };
  };
  await page.mouse.move(...(await spot(page, ...BARE)), { steps: 4 });
  await page.waitForTimeout(500);
  const leaving = await during(async () => {
    await page.evaluate(() => {
      document.querySelector('canvas')!.dispatchEvent(new PointerEvent('pointerleave', { pointerType: 'mouse' }));
    });
    await page.waitForTimeout(1000);
  });
  expect(leaving.turned).toBeLessThan(95);
});
test('holding the left button drags food instead of cutting it', async ({ page }) => {
  await enter(page);
  await page.waitForTimeout(1600);
  const [x, y] = await find(page, 'tomato'),
    hand = (): Promise<string | undefined> => page.evaluate(() => window.kitchen.simulation.inHand?.food.id);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.waitForTimeout(300);
  expect(await hand()).toBe('tomato');
  await page.mouse.move(x - 130, y + 90, { steps: 10 });
  await page.waitForTimeout(500);
  await page.mouse.up();
  await page.waitForTimeout(700);
  const [a, b] = await find(page, 'tomato');
  expect(Math.hypot(a - x + 130, b - y - 90)).toBeLessThan(30);
  expect(await hand()).toBeUndefined();
  expect(await pieces(page, 'tomato')).toBe(1);
  expect(await page.locator('dialog[open]').count()).toBe(0);
  expect(await page.evaluate(() => window.kitchen.cuts)).toBe(0);
  await page.mouse.move(a, b);
  await page.mouse.down();
  await page.mouse.move(a + 60, b, { steps: 3 });
  await page.waitForTimeout(60);
  expect(await hand()).toBe('tomato');
  await page.mouse.move(a, b);
  await page.mouse.up();
  await page.waitForTimeout(500);
  expect(await pieces(page, 'tomato')).toBe(1); // moving at once also drags
  await chop(page, 'tomato');
  await expect(tray(page, 'about')).toBeVisible();
});
test('a slow click still cuts, and food pulled off the board stays on it', async ({ page }) => {
  await enter(page);
  await page.waitForTimeout(1600);
  let [x, y] = await find(page, 'carrot');
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.waitForTimeout(260);
  await page.mouse.up();
  await expect(tray(page, 'resume')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(tray(page, 'resume')).toBeHidden();
  [x, y] = await find(page, 'cheese');
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.waitForTimeout(250);
  await page.mouse.move(1438, 2, { steps: 8 });
  await page.waitForTimeout(600);
  await page.mouse.up();
  await page.waitForTimeout(600);
  const p = await page.evaluate(() => window.kitchen.simulation.middleOf('cheese')!);
  expect(Math.abs(p[0])).toBeLessThan(6.6);
  expect(Math.abs(p[1])).toBeLessThan(4.1);
  expect(await pieces(page, 'cheese')).toBe(1);
});
test('clicking never turns the knife', async ({ page }) => {
  await enter(page);
  await page.evaluate(() => window.kitchen.simulation.opened.add('tomato'));
  await page.mouse.move(...(await find(page, 'tomato')));
  await page.waitForTimeout(600);
  const yaw = (): Promise<number> => page.evaluate(() => (window.kitchen as unknown as { overYaw: number }).overYaw);
  const a = await yaw();
  for (let i = 0; i < 6; i++) {
    await tap(page, 1, 500);
    expect(Math.abs((await yaw()) - a)).toBeLessThan(1);
  }
  await page.mouse.move(...(await spot(page, ...BARE)));
  await tap(page, 3, 120);
  await page.waitForTimeout(500);
  expect(Math.abs((await yaw()) - a)).toBeLessThan(1);
});
test('the counter adds one for every cut through food and keeps its number', async ({ page }) => {
  await enter(page);
  const shown = (): Promise<number> =>
    page.evaluate(() => (window.kitchen as unknown as { tally: { shown: number } }).tally.shown);
  expect(await shown()).toBe(0);
  await page.mouse.move(...(await spot(page, ...BARE)));
  await tap(page, 1, 500);
  expect(await shown()).toBe(0); // bare board
  await page.evaluate(() => window.kitchen.simulation.opened.add('eggplant'));
  for (let i = 1; i <= 3; i++) {
    await chop(page, 'eggplant');
    await page.waitForTimeout(900);
    expect(await shown()).toBe(i);
  }
  await page.mouse.click(...(await beside(page, 'bowl')));
  await page.waitForTimeout(300);
  expect(await shown()).toBe(3);
  await enter(page);
  expect(await shown()).toBe(3);
});
test('the bar at the top opens every window', async ({ page }) => {
  await enter(page);
  const bar = page.getByRole('navigation', { name: 'Sections' });
  for (const [name, id] of [
    ['About me', 'about'],
    ['Projects', 'projects'],
    ['Experience', 'experience'],
    ['Skills', 'skills'],
    ['Résumé', 'resume'],
  ] as const) {
    await bar.getByRole('link', { name }).click();
    await expect(tray(page, id)).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`#${id}$`));
    await page.waitForTimeout(500);
    await page.keyboard.press('Escape');
    await expect(tray(page, id)).toBeHidden();
  }
  expect(await page.evaluate(() => window.kitchen.cuts)).toBe(0);
});
test('starting fresh wipes the marks off the board at once', async ({ page }) => {
  await enter(page);
  await page.waitForTimeout(1600);
  const [x, y] = await spot(page, ...BARE),
    look = async (): Promise<Buffer> => {
      await page.mouse.move(12, 500);
      await page.waitForTimeout(1900);
      return page.screenshot({ clip: { x: x - 22, y: y - 45, width: 44, height: 90 } });
    };
  const differ = (a: Buffer, b: Buffer): Promise<number> =>
    page.evaluate(
      async (two) => {
        const [p, q] = await Promise.all(
          two.map(async (s) => {
            const i = await createImageBitmap(await (await fetch(`data:image/png;base64,${s}`)).blob()),
              c = new OffscreenCanvas(i.width, i.height).getContext('2d')!;
            c.drawImage(i, 0, 0);
            return c.getImageData(0, 0, i.width, i.height).data;
          }),
        );
        let most = 0;
        for (let i = 0; i < p!.length; i++) most = Math.max(most, Math.abs(p![i]! - q![i]!));
        return most;
      },
      [a.toString('base64'), b.toString('base64')],
    );
  const clean = await look();
  await page.mouse.move(x, y);
  await tap(page, 1, 500);
  const cut = await look();
  expect(await differ(clean, cut)).toBeGreaterThan(40);
  await page.mouse.click(...(await beside(page, 'bowl')));
  expect(await differ(clean, await look())).toBeLessThan(12);
});
test('the pointer is a grabbing hand while food is dragged, and only then', async ({ page }) => {
  await enter(page);
  const at = await find(page, 'tomato'),
    cursor = (): Promise<string> => page.locator('.kitchen canvas').evaluate((c) => getComputedStyle(c).cursor);
  await page.mouse.move(...at);
  await page.waitForTimeout(200);
  expect(await cursor()).toBe('none');
  await page.mouse.down();
  await page.mouse.move(at[0] - 60, at[1] + 40, { steps: 6 });
  await page.waitForTimeout(300);
  expect(await cursor()).toBe('grabbing');
  await page.mouse.up();
  await page.waitForTimeout(300);
  expect(await cursor()).toBe('none');
});
test('the cut counter lies still while the page loads, even when the first frame is stamped early', async ({
  page,
}) => {
  await enter(page);
  const far = await page.evaluate(async () => {
    const k = window.kitchen as unknown as {
        busyUntil: number;
        lastFrame: number;
        tally: { mesh: { position: { z: number } } };
      },
      frame = (): Promise<number> => new Promise((r) => requestAnimationFrame(r)),
      rest = -0.64;
    let most = 0;
    k.busyUntil = performance.now() + 3000;
    await frame();
    k.lastFrame = performance.now() + 600;
    for (let i = 0; i < 40; i++) {
      await frame();
      most = Math.max(most, Math.abs(k.tally.mesh.position.z - rest));
    }
    return most;
  });
  expect(far).toBeLessThan(0.001);
});
test('after Start fresh every food is heard as it touches the board', async ({ page }) => {
  await enter(page);
  await page.mouse.move(...(await spot(page, ...BARE)));
  await tap(page, 1, 700);
  const [sounds, lands] = await page.evaluate(async () => {
    const k = window.kitchen as unknown as {
        audio: { play(n: string, o: { at?: number }): void };
        clock: { time: number };
        arriveFrom: number;
        dropIn(f: string): number;
        reset(): void;
      },
      play = k.audio.play.bind(k.audio),
      heard: number[] = [],
      seen = new Map<string, number>();
    k.audio.play = (n, o) => {
      if (n === 'land' || n === 'slap') heard.push(k.clock.time - k.arriveFrom + (o.at ?? 0));
      play(n, o);
    };
    k.reset();
    for (const end = performance.now() + 1700; performance.now() < end;) {
      await new Promise((r) => requestAnimationFrame(r));
      for (const f of ['fish', 'tomato', 'cheese', 'eggplant', 'carrot', 'scallion'])
        if (!seen.has(f) && k.dropIn(f) < 0.2) seen.set(f, k.clock.time - k.arriveFrom);
    }
    return [heard, [...seen.values()].sort((a, b) => a - b)];
  });
  expect(sounds).toHaveLength(6);
  sounds!.forEach((t, i) => {
    expect(Math.abs(t - lands![i]!)).toBeLessThan(0.06);
  });
});
test('the paper note counts the cuts and remembers them', async ({ page }) => {
  const note = (): Promise<number> =>
    page.evaluate(() => (window.kitchen as unknown as { tally: { shown: number } }).tally.shown);
  await enter(page);
  expect(await note()).toBe(0);
  await chop(page, 'cheese');
  await expect(tray(page, 'experience')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(tray(page, 'experience')).toBeHidden();
  const cuts = await note();
  expect(cuts).toBeGreaterThan(0);
  await page.mouse.click(...(await beside(page, 'bowl')));
  await page.waitForTimeout(900);
  expect(await note()).toBe(cuts); // fresh food does not start the count again
  await enter(page);
  expect(await note()).toBe(cuts); // nor does a reload
});
