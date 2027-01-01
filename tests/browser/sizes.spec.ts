import type { Page } from '@playwright/test';
import { NAME } from '../../src/kitchen/config';
import { PROJECTS, enter, tray, expect, test } from './kitchen';

test('board, labels and props fit every screen shape', async ({ page }) => {
  test.slow();
  await enter(page);
  for (const [width, height] of [
    [320, 568],
    [375, 667],
    [390, 844],
    [430, 932],
    [568, 320],
    [844, 390],
    [768, 1024],
    [1024, 768],
    [1180, 820],
    [1280, 720],
    [1366, 768],
    [1600, 1000],
    [1920, 1080],
    [2560, 1080],
    [3840, 2160],
  ] as const) {
    await page.setViewportSize({ width, height });
    await expect
      .poll(() =>
        page.evaluate(
          ([w, h]) => {
            const k = window.kitchen as unknown as { size: { w: number; h: number } };
            return (
              k.size.w === w &&
              k.size.h === h! - (w! / h! < 0.85 ? 46 : 0) &&
              /* the bar */ window.kitchen.report().layout === (w! / h! < 1 ? 'portrait' : 'desktop')
            );
          },
          [width, height],
        ),
      )
      .toBe(true);
    const out = await page.evaluate((names) => {
      const k = window.kitchen,
        L = (
          k as unknown as {
            labels: { size: number; propSize: number; food: Map<string, Strip>; props: Map<string, Strip> };
          }
        ).labels,
        tall = k.report().layout === 'portrait',
        [bw, bh] = tall ? [7.6, 12.6] : [13.2, 8.2],
        bad: string[] = [];
      type Strip = { x: number; y: number; z?: number; w: number };
      const see = (n: string, x: number, y: number, z = 0): void => {
        const [a, b] = k.toScreen(x, y, z);
        if (a < -1 || b < -1 || a > innerWidth + 1 || b > innerHeight + 1)
          bad.push(`${n} ${Math.round(a)},${Math.round(b)}`);
      };
      see('board', -bw / 2, -bh / 2);
      see('board', bw / 2, bh / 2);
      for (const [all, size] of [
        [L.food, L.size],
        [L.props, L.propSize],
      ] as const)
        for (const [n, s] of all) {
          see(n, s.x - (s.w * size) / 2, s.y, s.z);
          see(n, s.x + (s.w * size) / 2, s.y, s.z);
        }
      // the name on the towel and the bar keep clear of each other, of the board and of the edges
      const [x0, y0, x1, y1] = names[tall ? 'portrait' : 'desktop'],
        [left, high] = k.toScreen(x0, y1, -0.67),
        [right, low] = k.toScreen(x1, y0, -0.67);
      const n = document.querySelector('.bar ul')!.getBoundingClientRect(),
        top = k.toScreen(0, bh / 2)[1];
      if (left < 0 || high < (tall ? n.bottom : 0)) bad.push('name off the screen');
      if (n.left < 0 || n.right > innerWidth || n.top < 0) bad.push('bar off the screen');
      if (n.bottom > top) bad.push('bar on the board');
      if (low > top) bad.push('name on the board');
      if (right > n.left && low > n.top && high < n.bottom) bad.push('name on the bar');
      const c = (
          k as unknown as {
            tally: {
              mesh: {
                geometry: { parameters: { width: number; height: number } };
                position: { x: number; y: number; z: number };
              };
            };
          }
        ).tally.mesh,
        { width: w, height: q } = c.geometry.parameters;
      see('counter', c.position.x - w / 2, c.position.y + q / 2, c.position.z);
      see('counter', c.position.x + w / 2, c.position.y - q / 2, c.position.z);
      return bad;
    }, NAME);
    expect(out, `${width} x ${height}`).toEqual([]);
  }
});
test('windows fit small and large screens', async ({ page }) => {
  for (const [width, height] of [
    [320, 568],
    [568, 320],
    [1024, 768],
    [2560, 1080],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.goto('/?no-kitchen#experience');
    const t = tray(page, 'experience');
    await expect(t).toBeVisible();
    await page.waitForTimeout(450);
    const b = (await t.getByRole('button', { name: 'Back to the board' }).boundingBox())!;
    expect(b.y).toBeGreaterThanOrEqual(0);
    expect(b.y + b.height).toBeLessThanOrEqual(height);
    expect(b.x + b.width).toBeLessThanOrEqual(width);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  }
});
test('text can be made twice as big', async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 450 });
  await page.goto(PROJECTS[0]!.path);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});
test('losing the graphics card for a moment brings the kitchen back; for good, the plain menu', async ({ page }) => {
  await enter(page);
  await page.evaluate(() => {
    const k = window.kitchen as unknown as { renderer: { getContext(): WebGL2RenderingContext } },
      x = k.renderer.getContext().getExtension('WEBGL_lose_context')!;
    (window as unknown as { x: typeof x }).x = x;
    x.loseContext();
  });
  await page.waitForTimeout(800);
  await page.evaluate(() => {
    (window as unknown as { x: WEBGL_lose_context }).x.restoreContext();
  });
  await page.waitForTimeout(1500);
  const a = await page.evaluate(() => window.kitchen.report().time);
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => window.kitchen.report().time)).toBeGreaterThan(a);
  await expect(page.locator('body')).toHaveAttribute('data-kitchen', 'ready');
  await page.evaluate(() => {
    (window as unknown as { x: WEBGL_lose_context }).x.loseContext();
  });
  await expect(page.locator('body')).toHaveAttribute('data-kitchen', 'failed', { timeout: 8000 });
  await expect(page.locator('.menu')).toBeVisible();
});
test('a full visit leaves nothing in the console', async ({ page }) => {
  const said: string[] = [];
  page.on('console', (m) => {
    if (['error', 'warning'].includes(m.type())) said.push(m.text());
  });
  page.on('pageerror', (e) => said.push(e.message));
  page.on('response', (r) => {
    if (r.status() >= 400) said.push(`${r.status()} ${r.url()}`);
  });
  await enter(page);
  await page.mouse.click(520, 470);
  for (const u of [PROJECTS[0]!.path, '/#about']) {
    await page.goto(u);
    await page.waitForTimeout(700);
  }
  expect(said).toEqual([]);
});
/** How much of a tray's content can be seen, in pixels. Counts as plenty if all of it can. */
const seen = (page: Page, id: string): Promise<number> =>
  tray(page, id).evaluate((t) => {
    const c = t.querySelector('.tray-content')!.getBoundingClientRect(),
      i = t.querySelector('.tray-inside')!.getBoundingClientRect();
    const inner = t.querySelector('.tray-content')!,
      part = Math.min(c.bottom, i.bottom, innerHeight) - Math.max(c.top, i.top, 0);
    return inner.scrollHeight <= Math.ceil(part) ? 999 : part;
  });
for (const [width, height, least] of [
  [320, 256, 90], // what 400% zoom leaves of a 1280 x 1024 screen
  [568, 320, 150],
] as const)
  test(`windows can be read at ${width} x ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    for (const id of ['about', 'projects', 'experience', 'skills', 'resume']) {
      await page.goto('/?no-kitchen');
      await page.goto(`/?no-kitchen#${id}`);
      const t = tray(page, id);
      await expect(t).toBeVisible();
      await page.waitForTimeout(450);
      expect(await seen(page, id), id).toBeGreaterThanOrEqual(least);
      const last = t.locator('.tray-content :is(p, li, button, a):visible').last();
      await last.scrollIntoViewIfNeeded();
      await expect(last).toBeInViewport();
      await t.getByRole('button', { name: 'Back to the board' }).click();
      await expect(t).toBeHidden();
    }
  });
test('the skills window shows what was used where', async ({ page }) => {
  await page.goto('/?no-kitchen#skills');
  const t = tray(page, 'skills'),
    buttons = t.locator('[data-used]');
  await expect(t).toBeVisible();
  const before = await t.locator('.labels').evaluateAll((all) => all.map((l) => l.getBoundingClientRect().height));
  for (const b of await buttons.all()) {
    await b.click();
    await expect(b).toHaveAttribute('aria-pressed', 'true');
    await expect(t.locator('[data-used][aria-pressed=true]')).toHaveCount(1);
    const name = (await b.textContent())!,
      marked = await t.locator('.used').allTextContents();
    expect(marked.length, name).toBeGreaterThan(0);
    await expect(t.getByRole('status')).toHaveText(`${name}: ${marked.join(', ')}`);
  }
  // marking moves nothing
  expect(await t.locator('.labels').evaluateAll((all) => all.map((l) => l.getBoundingClientRect().height))).toEqual(
    before,
  );
  await buttons.last().click();
  await expect(t.locator('.used')).toHaveCount(0);
});
test('a window always opens at its top', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 500 });
  await page.goto('/?no-kitchen#about');
  const t = tray(page, 'about'),
    scrolled = () => t.evaluate((d) => ['.tray-inside', '.tray-content'].map((q) => d.querySelector(q)!.scrollTop));
  await t.locator('.tray-content').evaluate((c) => {
    c.append(Object.assign(document.createElement('div'), { style: 'height: 900px' })); // however short the words are
    c.scrollTop = 9999;
  });
  expect((await scrolled())[1]).toBeGreaterThan(20);
  await page.keyboard.press('Escape');
  await expect(t).toBeHidden();
  await page.locator('.menu [data-section=about]').click();
  await expect(t).toBeVisible();
  expect(await scrolled()).toEqual([0, 0]);
});
test('labels and the bar stay readable and tappable on small phones', async ({ page }) => {
  await enter(page);
  for (const [width, height] of [
    [320, 568],
    [390, 844],
    [844, 390],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(900);
    const small = await page.evaluate(() => {
      type Strip = { w: number; mesh: { scale: { x: number }; material: { map: { image: HTMLCanvasElement } } } };
      const k = window.kitchen as unknown as {
          size: { w: number; unitsW: number };
          labels: { food: Map<string, Strip>; props: Map<string, Strip> };
        },
        bad: string[] = [];
      for (const [n, s] of [...k.labels.food, ...k.labels.props]) {
        const c = s.mesh.material.map.image,
          px = Number(c.dataset.letters),
          tall = ((px / c.width) * s.w * s.mesh.scale.x * k.size.w) / k.size.unitsW;
        // a small letter of 6 px is what 12 px type has
        if (!(tall >= 6)) bad.push(`${n} ${tall.toFixed(1)}`);
      }
      return bad;
    });
    expect(small, `${width} x ${height}`).toEqual([]);
  }
  // a tap 5 px above or below what the bar shows still counts
  const reach = await page.locator('.bar a').evaluateAll((links) =>
    links.map((a) => {
      const b = a.getBoundingClientRect(),
        x = b.left + b.width / 2;
      let n = 0;
      for (let y = 0; y < b.bottom + 20; y++) if (document.elementFromPoint(x, y)?.closest('a') === a) n++;
      return n;
    }),
  );
  expect(Math.min(...reach)).toBeGreaterThanOrEqual(32);
});
test('a tray is no taller than it needs to be, and its words line up with its heading', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const id of ['about', 'experience', 'skills', 'resume']) {
    await page.goto('/?no-kitchen');
    await page.goto(`/?no-kitchen#${id}`);
    await tray(page, id).evaluate((d) => Promise.all(d.getAnimations().map((a) => a.finished)));
    const m = await tray(page, id).evaluate((d) => {
      const t = d.getBoundingClientRect(),
        all = [...d.querySelectorAll('.tray-content :is(p, li, a, img)')].map((e) => e.getBoundingClientRect()),
        x = (q: string): number => d.querySelector(q)!.getBoundingClientRect().left;
      return {
        empty: (t.bottom - Math.max(...all.map((b) => b.bottom))) / t.height,
        off: Math.abs(x('.lead') - x('h2')),
      };
    });
    expect(m.empty, id).toBeLessThan(1 / 3);
    expect(m.off, id).toBeLessThan(2);
  }
});
test('the name on the towel of a project page leads home', async ({ page }) => {
  await page.goto(PROJECTS[0]!.path);
  const link = page.getByRole('link', { name: 'Chanson Tang' });
  for (const width of [320, 820, 821, 1100, 1440, 1920, 2560, 3840]) {
    await page.setViewportSize({ width, height: 900 });
    const b = (await link.boundingBox())!,
      strip = (await page.locator('.strip').boundingBox())!,
      bar = (await page.locator('.strip .bar ul').boundingBox())!,
      wide = Math.max(1100, width);
    expect(b.height, `${width} px`).toBeGreaterThanOrEqual(44);
    expect(b.y + b.height, `${width} px`).toBeLessThanOrEqual(strip.y + strip.height);
    // the name ends at 22.7% of strip.webp and the stripe begins at 26%; the picture is at least 1100 px wide
    expect(b.x + b.width, `${width} px`).toBeGreaterThan(wide * 0.227);
    expect(b.x + b.width, `${width} px`).toBeLessThan(wide * 0.26);
    const apart = b.x + b.width <= bar.x || bar.y + bar.height <= b.y;
    expect(apart, `${width} px`).toBe(true);
  }
  await link.click();
  await expect(page).toHaveURL('/');
});
