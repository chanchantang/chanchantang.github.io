import { PROJECTS, enter, find, pieces, report, tray, expect, test } from './kitchen';

test('tap cuts and opens; the button is easy to reach', async ({ page }) => {
  await enter(page);
  expect((await report(page)).layout).toBe('portrait');
  await page.touchscreen.tap(...(await find(page, 'eggplant')));
  await expect(tray(page, 'projects')).toBeVisible();
  const b = tray(page, 'projects').getByRole('button', { name: 'Back to the board' }),
    box = (await b.boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(44);
  expect(box.y + box.height).toBeLessThan(page.viewportSize()!.height);
  await b.tap();
  await expect(tray(page, 'projects')).toBeHidden();
  expect(await pieces(page, 'eggplant')).toBeGreaterThan(3);
});
test('hold, slide and let go to aim', async ({ page, context }) => {
  await enter(page);
  const cdp = await context.newCDPSession(page),
    send = (type: 'touchStart' | 'touchMove' | 'touchEnd', x = 0, y = 0) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] }),
    [x, y] = await find(page, 'cheese');
  await send('touchStart', x - 60, y + 130);
  await page.waitForTimeout(350);
  await send('touchMove', x - 20, y + 100);
  await send('touchMove', x, y + 84);
  await page.waitForTimeout(150);
  expect(await pieces(page, 'cheese')).toBe(1);
  await send('touchEnd');
  await expect(tray(page, 'experience')).toBeVisible();
  expect(await pieces(page, 'cheese')).toBe(2);
});
test('turning the phone keeps what was cut', async ({ page }) => {
  await enter(page);
  await page.touchscreen.tap(...(await find(page, 'tomato')));
  await expect(tray(page, 'about')).toBeVisible();
  await tray(page, 'about').getByRole('button', { name: 'Back to the board' }).tap();
  await expect(tray(page, 'about')).toBeHidden();
  const n = await pieces(page, 'tomato');
  await page.waitForTimeout(300);
  const v = page.viewportSize()!;
  await page.setViewportSize({ width: v.height, height: v.width });
  await expect.poll(async () => (await report(page)).layout).toBe('desktop');
  await page.waitForTimeout(300);
  expect(await pieces(page, 'tomato')).toBe(n);
  expect((await report(page)).marks).toBeGreaterThan(0);
  const off = await page.evaluate(
    () =>
      [...window.kitchen.simulation.pieces.values()].filter((p) => Math.abs(p.p[0]) > 6.7 || Math.abs(p.p[1]) > 4.2)
        .length,
  );
  expect(off).toBe(0);
});
test('every project shows its name, and screen readers hear which arrow keys to use', async ({ page }) => {
  for (const [width, height, turned] of [
    [320, 568, 'horizontal'],
    [390, 844, 'horizontal'],
    [1366, 768, 'vertical'],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.goto('/?no-kitchen');
    await page.goto('/?no-kitchen#projects');
    const t = tray(page, 'projects');
    await expect(t.getByRole('tablist')).toHaveAttribute('aria-orientation', turned);
    await t.evaluate((d) => Promise.all(d.getAnimations().map((a) => a.finished))); // it slides in
    for (const p of PROJECTS) {
      const box = (await t.getByRole('tab', { name: p.title }).locator('span').boundingBox())!;
      expect(box.height, p.title).toBeGreaterThanOrEqual(14);
      expect(box.width, p.title).toBeGreaterThan(20);
    }
    const more = (await t.getByRole('link', { name: 'Read the full story' }).boundingBox())!;
    expect(more.height).toBeGreaterThanOrEqual(44);
    if (width === 1366) expect(more.y + more.height).toBeLessThan(height);
  }
});
test('nothing scrolls sideways on any page', async ({ page }) => {
  for (const p of ['/', ...PROJECTS.map((x) => x.path), '/404.html']) {
    await page.goto(p);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  }
});
test('with the browser bars showing, every project can still be seen and chosen', async ({ page }) => {
  for (const [width, height] of [
    [320, 568],
    [360, 660],
    [375, 553],
    [390, 664],
    [430, 739],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.goto('/?no-kitchen');
    await page.goto('/?no-kitchen#projects');
    const t = tray(page, 'projects');
    await t.evaluate((d) => Promise.all(d.getAnimations().map((a) => a.finished)));
    for (const p of PROJECTS)
      await expect(t.getByRole('tab', { name: p.title }), `${width} x ${height}`).toBeInViewport({ ratio: 1 });
    if (height > 600) await expect(t.getByRole('link', { name: 'Read the full story' })).toBeInViewport({ ratio: 1 });
  }
});
test('a phone shows neither the picture of the résumé nor the papers on the counter', async ({ page }) => {
  await enter(page);
  const names = await page.evaluate(() =>
    (window.kitchen as unknown as { props: { list: { id: string }[] } }).props.list.map((p) => p.id),
  );
  expect(names).toContain('radio');
  expect(names).not.toContain('cards');
  await page.goto('/?no-kitchen#resume');
  await expect(tray(page, 'resume').getByRole('link', { name: 'Download the PDF' })).toBeVisible();
  await expect(tray(page, 'resume').locator('.sheet')).toBeHidden();
});
