import AxeBuilder from '@axe-core/playwright';
import { PROJECTS, beside, enter, needsGraphics, pieces, tray, expect, test } from './kitchen';

test('everything works from the keyboard', async ({ page }) => {
  await enter(page);
  await page.keyboard.press('Tab');
  const about = page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name: 'About me' });
  await expect(about).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(tray(page, 'about')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(tray(page, 'about')).toBeHidden();
  await expect(about).toBeFocused();
  for (let i = 0; i < 5; i++) await page.keyboard.press('Tab');
  const tomato = page.getByRole('button', { name: 'Tomato: About me' });
  await expect(tomato).toBeFocused();
  await page.waitForTimeout(400);
  await page.keyboard.press('Enter');
  await expect(tray(page, 'about')).toBeVisible();
  expect(await pieces(page, 'tomato')).toBeGreaterThan(1);
  await page.keyboard.press('Escape');
  await expect(tray(page, 'about')).toBeHidden();
  await expect(tomato).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(tray(page, 'about')).toBeVisible(); // the button always opens it
  await page.keyboard.press('Escape');
  await expect(tray(page, 'about')).toBeHidden();
  for (let i = 0; i < 5; i++) await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: /Fish/ })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-say]')).not.toBeEmpty();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Start fresh' })).toBeFocused();
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  expect(await pieces(page, 'tomato')).toBe(1);
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Sound' })).toBeFocused();
});
test('reduced motion: cuts jump to their end, nothing shakes, no water', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await enter(page);
  await page.evaluate(() => {
    window.kitchen.simulation.forceCatch = false;
  });
  await page.waitForTimeout(400);
  const moved = await page.evaluate(
    () =>
      new Promise<number>((d) => {
        const f = window.kitchen.simulation.fish!,
          a = [...f.pose.c];
        setTimeout(() => {
          d(Math.max(...a.map((v, i) => Math.abs(v - f.pose.c[i]!))));
        }, 700);
      }),
  );
  expect(moved).toBeLessThan(0.002);
  for (let i = 0; i < 5; i++) {
    await page.mouse.click(520, 300);
    await page.waitForTimeout(170);
  }
  const s = await page.evaluate(() => {
    const k = window.kitchen as unknown as { camera: { position: { z: number } } };
    return [k.camera.position.z, window.kitchen.report().water, window.kitchen.report().awake];
  });
  expect(s[0]).toBe(34);
  expect(s[1]).toBe(0);
});
test('there is no list page and nothing that leads to one', async ({ page }) => {
  await enter(page);
  await expect(page.getByText('Read as a list')).toHaveCount(0);
  await expect(page.locator('a[href*="/list"]')).toHaveCount(0);
  await page.mouse.click(...(await beside(page, 'cards')));
  await page.waitForTimeout(500);
  expect(new URL(page.url()).pathname).toBe('/');
  await expect(page.locator('dialog[open]')).toHaveCount(0); // the paper is only paper
  expect((await page.goto('/list/'))!.status()).toBe(404);
});
test('without JavaScript every section can still be read', async ({ browser }) => {
  const c = await browser.newContext({ javaScriptEnabled: false }),
    p = await c.newPage();
  await p.goto('/');
  await expect(p.locator('h1')).toBeVisible();
  await p.getByRole('link', { name: 'Experience' }).click();
  await expect(p).toHaveURL(/#window-experience$/);
  await expect(p.getByRole('heading', { name: 'Experience', exact: true })).toBeInViewport();
  for (const name of ['About me', 'Projects', 'Skills', 'Résumé'])
    await expect(p.getByRole('heading', { name, exact: true })).toBeVisible();
  await expect(p.locator('.project:visible')).toHaveCount(PROJECTS.length);
  await c.close();
});
test('without graphics the sections open from a plain menu', async ({ page }) => {
  await page.goto('/?no-kitchen');
  await expect(page.locator('body')).toHaveAttribute('data-kitchen', 'failed');
  await page.getByRole('link', { name: 'Skills' }).click();
  await expect(tray(page, 'skills')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(tray(page, 'skills')).toBeHidden();
});
test('a missing file fails kindly', async ({ page }) => {
  await page.route('**/food.pack', (r) => r.abort());
  await page.goto('/?inspect');
  await expect(page.locator('body')).toHaveAttribute('data-kitchen', 'failed', { timeout: 20_000 });
  await expect(page.locator('.menu')).toBeVisible();
});
for (const path of [
  '/',
  '/#projects',
  '/#about',
  '/#experience',
  '/#skills',
  '/#resume',
  PROJECTS[0]!.path,
  '/404.html',
  '/?no-kitchen',
])
  test(`no accessibility errors: ${path}`, async ({ page }) => {
    await page.goto(path);
    await page.waitForTimeout(900);
    const { violations } = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
  });
test('a slow kitchen says that it is on its way', async ({ page }) => {
  needsGraphics();
  await page.route('**/food.pack', async (r) => {
    await new Promise((d) => setTimeout(d, 3500));
    await r.continue();
  });
  await page.goto('/?inspect');
  const line = page.locator('.loading'),
    done = (): Promise<number> =>
      line.evaluate((e) => Number((e as HTMLElement).style.getPropertyValue('--done') || 0));
  await expect(line).toBeVisible({ timeout: 2500 });
  await expect(line).toContainText('Setting out the food');
  await expect.poll(done, { timeout: 3000 }).toBeGreaterThan(0.5); // everything but the one slow file
  expect(await done()).toBeLessThan(0.8);
  await expect(page.locator('body')).toHaveAttribute('data-kitchen', 'ready', { timeout: 20_000 });
  expect(await done()).toBe(1);
  await expect(line).toBeHidden();
  await page.goto('/?no-kitchen');
  await page.waitForTimeout(2200);
  await expect(line).toBeHidden();
});
test('every page leads to every section, and to nothing it does not need', async ({ page }) => {
  const kitchen: string[] = [];
  page.on('request', (r) => {
    if (/food\.|look\.pack|boot/.test(r.url())) kitchen.push(r.url());
  });
  for (const path of [PROJECTS[0]!.path, '/404.html']) {
    await page.goto(path);
    const bar = page.getByRole('navigation', { name: 'Sections' });
    expect(await bar.getByRole('link').evaluateAll((l) => l.map((a) => a.getAttribute('href')))).toEqual(
      ['about', 'projects', 'experience', 'skills', 'resume'].map((id) => `/#${id}`),
    );
    expect(kitchen).toEqual([]);
  }
  await page.goto(PROJECTS[0]!.path);
  await page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name: 'Résumé' }).click();
  await expect(tray(page, 'resume')).toBeVisible();
});
test('however a section is opened, its heading has the focus', async ({ page }) => {
  for (const [width, height] of [
    [1440, 900],
    [390, 844],
    [568, 320],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.goto('/?no-kitchen');
    await expect(page.locator('body')).toHaveAttribute('data-kitchen', 'failed');
    await page.locator('.menu [data-section=about]').click(); // an ordinary link
    await page.waitForTimeout(400);
    await expect(tray(page, 'about').locator('h2')).toBeFocused();
    await page.goto(PROJECTS[0]!.path);
    await page.goto('/#skills'); // from the address
    await page.waitForTimeout(600);
    await expect(tray(page, 'skills').locator('h2')).toBeFocused();
  }
});
test('without JavaScript the menu on other pages still leads to the right section', async ({ browser }) => {
  const c = await browser.newContext({ javaScriptEnabled: false }),
    p = await c.newPage();
  await p.goto(PROJECTS[0]!.path);
  await p.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name: 'Skills' }).click();
  await expect(p.getByRole('heading', { name: 'Skills', exact: true })).toBeInViewport();
  await c.close();
});
test('a long tray can be scrolled with the keyboard', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 600 });
  await page.goto('/?no-kitchen');
  await page.locator('.tray-content').evaluateAll((all) => {
    for (const c of all) c.append(Object.assign(document.createElement('div'), { style: 'height: 900px' }));
  });
  await page.goto('/?no-kitchen#skills');
  const words = tray(page, 'skills').locator('.tray-content');
  await expect(words).toBeVisible();
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a']).analyze();
  expect(violations.map((v) => v.id)).toEqual([]);
  await words.focus();
  await page.keyboard.press('PageDown');
  await expect.poll(() => words.evaluate((c) => c.scrollTop)).toBeGreaterThan(50);
});
