import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import {
  BARE,
  PROJECTS,
  beside,
  chop,
  enter,
  needsGraphics,
  find,
  pieces,
  report,
  spot,
  tray,
  expect,
  test,
} from './kitchen';

const OPENS = {
  tomato: 'about',
  cheese: 'experience',
  eggplant: 'projects',
  carrot: 'resume',
  scallion: 'skills',
} as const;

for (const [food, section] of Object.entries(OPENS) as [keyof typeof OPENS, string][])
  test(`${food}: cut, read, return`, async ({ page }) => {
    await enter(page);
    const before = await pieces(page, food);
    await chop(page, food);
    await expect(tray(page, section)).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`#${section}$`));
    await expect(tray(page, section).locator('h2')).toBeFocused();
    const cut = await pieces(page, food);
    expect(cut).toBeGreaterThan(before);
    await tray(page, section).getByRole('button', { name: 'Back to the board' }).click();
    await expect(tray(page, section)).toBeHidden();
    await expect(page).not.toHaveURL(/#/);
    expect(await pieces(page, food)).toBe(cut); // coming back must not reset anything
    expect((await report(page)).marks).toBeGreaterThan(0);
  });

test('every way out of a window works', async ({ page }) => {
  await enter(page);
  await chop(page, 'cheese');
  const t = tray(page, 'experience');
  await expect(t).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(t).toBeHidden();
  const label = await spot(page, 4.85, -0.26);
  await page.mouse.click(...label);
  await expect(t).toBeVisible(); // the label opens it again
  await page.waitForTimeout(450);
  await page.mouse.click(12, 450);
  await expect(t).toBeHidden();
  await page.mouse.click(...label);
  await expect(t).toBeVisible();
  await page.evaluate(() => {
    history.back();
  });
  await expect(t).toBeHidden();
  await expect(page).not.toHaveURL(/#/); // the browser's Back button; goBack() waits for a load Firefox never reports here
});

test('second cuts keep dicing without reopening the window', async ({ page }) => {
  await enter(page);
  await chop(page, 'cheese');
  await expect(tray(page, 'experience')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(tray(page, 'experience')).toBeHidden();
  let last = await pieces(page, 'cheese');
  for (let i = 0; i < 4; i++) {
    await chop(page, 'cheese');
    await page.waitForTimeout(700);
    const now = await pieces(page, 'cheese');
    expect(now).toBeGreaterThan(last);
    last = now;
  }
  await page.waitForTimeout(700);
  await expect(tray(page, 'experience')).toBeHidden();
});

test('projects: pick one, read its page, come back', async ({ page }) => {
  test.skip(PROJECTS.length < 2, 'one project has nothing to pick from');
  const second = PROJECTS[1]!,
    next = PROJECTS[2 % PROJECTS.length]!;
  await page.goto('/#projects');
  const t = tray(page, 'projects');
  await expect(t).toBeVisible();
  await t.getByRole('tab', { name: second.title }).click();
  await expect(t.getByRole('tabpanel')).toContainText(second.title);
  await page.keyboard.press('ArrowDown');
  await expect(t.getByRole('tab', { name: next.title })).toBeFocused();
  await t.getByRole('link', { name: 'Read the full story' }).click();
  await expect(page).toHaveURL((u) => u.pathname === next.path);
  await expect(page.locator('h1')).toHaveText(next.title);
  await page.getByRole('link', { name: 'Back to all projects' }).click();
  await expect(t).toBeVisible();
  await expect(t.getByRole('tab', { name: next.title })).toHaveAttribute('aria-selected', 'true');
});

test('the knife edge is on the pointer', async ({ page }) => {
  await enter(page);
  for (const [x, y] of [
    [520, 470],
    [900, 200],
    [1200, 780],
  ] as const) {
    await page.mouse.move(x, y, { steps: 4 });
    await page.waitForTimeout(450);
    const at = await page.evaluate(() => {
      const k = window.kitchen as unknown as { knife: { mesh: { matrix: { elements: number[] } } } },
        e = k.knife.mesh.matrix.elements,
        p = [0, 1, 2].map((i) => e[i]! * 0.05 + e[12 + i]!);
      return window.kitchen.toScreen(p[0]!, p[1]!, p[2]!);
    });
    expect(Math.hypot(at[0] - x, at[1] - y)).toBeLessThan(3);
  }
  expect(await page.locator('.kitchen canvas').evaluate((c) => getComputedStyle(c).cursor)).toBe('none');
});

test('grooves land exactly where the click was, and only on wood', async ({ page }) => {
  await enter(page);
  const [x, y] = await spot(page, ...BARE);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.up();
  await page.waitForTimeout(500);
  const mark = await page.evaluate(() =>
    (window.kitchen as unknown as { stage: { marks: { list: { x: number; y: number }[] } } }).stage.marks.list.at(-1)!,
  );
  expect(Math.hypot(mark.x - BARE[0], mark.y - BARE[1])).toBeLessThan(0.06);
  await page.mouse.click(...(await spot(page, -7.2, 0.5)));
  await page.waitForTimeout(500);
  expect((await report(page)).marks).toBe(1);
  expect(await page.locator('dialog[open]').count()).toBe(0);
});

test('a click on the board does not lose the window that is on its way', async ({ page }) => {
  await enter(page);
  await chop(page, 'cheese');
  await page.waitForTimeout(330);
  await page.mouse.click(...(await spot(page, ...BARE)));
  await page.waitForTimeout(1300);
  await expect(tray(page, 'experience')).toBeVisible();
  expect(await pieces(page, 'cheese')).toBe(2);
});

test('start fresh brings back whole food and a clean board', async ({ page }) => {
  await enter(page);
  await chop(page, 'carrot');
  await expect(tray(page, 'resume')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(tray(page, 'resume')).toBeHidden();
  await page.mouse.click(...(await beside(page, 'bowl')));
  await page.waitForTimeout(1400);
  expect(await pieces(page, 'carrot')).toBe(1);
  expect((await report(page)).marks).toBe(0);
  const [x] = await find(page, 'carrot');
  expect(x).toBeGreaterThan(0);
  await chop(page, 'carrot');
  await expect(tray(page, 'resume')).toBeVisible();
});

test('a window can be closed the moment it opens', async ({ page }) => {
  await enter(page);
  await chop(page, 'carrot');
  const t = tray(page, 'resume'),
    back = t.getByRole('button', { name: 'Back to the board' });
  await expect(t).toBeVisible();
  await t.evaluate((d) => Promise.all(d.getAnimations().map((a) => a.finished)));
  const b = (await back.boundingBox())!; // where the button ends up, not where it was while sliding in
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.up();
  await expect(t).toBeHidden({ timeout: 2500 });
});

/** Lets a test hide and show the tab, as switching to another one would. */
const hideable = (page: Page, hidden: boolean) =>
  page.addInitScript((start) => {
    let away = start;
    Object.defineProperty(document, 'hidden', { get: () => away });
    Object.defineProperty(document, 'visibilityState', { get: () => (away ? 'hidden' : 'visible') });
    (window as unknown as { away: (a: boolean) => void }).away = (a) => {
      away = a;
      document.dispatchEvent(new Event('visibilitychange'));
    };
  }, hidden);
const away = (page: Page, a: boolean) =>
  page.evaluate((x) => {
    (window as unknown as { away: (a: boolean) => void }).away(x);
  }, a);
/** How far the kitchen's own clock moves in a moment. */
const ticks = async (page: Page): Promise<number> => {
  const from = (await report(page)).time;
  await page.waitForTimeout(500);
  return (await report(page)).time - from;
};

test('a kitchen that loaded in a hidden tab runs as soon as the tab is shown', async ({ page }) => {
  await hideable(page, true);
  await enter(page);
  expect(await ticks(page)).toBe(0);
  await away(page, false);
  expect(await ticks(page)).toBeGreaterThan(0.2);
  await chop(page, 'cheese');
  await expect(tray(page, 'experience')).toBeVisible();
});
test('the kitchen stays still behind an open window, whatever the tab or the graphics card does', async ({ page }) => {
  await hideable(page, false);
  await enter(page);
  await page.locator('.bar [data-section=about]').click();
  await expect(tray(page, 'about')).toBeVisible();
  expect(await ticks(page)).toBe(0);
  await away(page, true);
  await away(page, false);
  expect(await ticks(page)).toBe(0);
  await page.evaluate(async () => {
    const k = window.kitchen as unknown as { renderer: { getContext(): WebGL2RenderingContext } },
      x = k.renderer.getContext().getExtension('WEBGL_lose_context')!;
    x.loseContext();
    await new Promise((d) => setTimeout(d, 300));
    x.restoreContext();
    await new Promise((d) => setTimeout(d, 1200));
  });
  expect(await ticks(page)).toBe(0);
  await page.keyboard.press('Escape');
  expect(await ticks(page)).toBeGreaterThan(0.2);
});
test('a damaged address opens the ordinary kitchen', async ({ page }) => {
  const wrong: string[] = [];
  page.on('pageerror', (e) => wrong.push(e.message));
  await enter(page, '', '#%E0%A4%A');
  expect(wrong).toEqual([]);
  await expect(page.locator('dialog[open]')).toHaveCount(0);
});
test('the address remembers which project is open', async ({ page }) => {
  const last = PROJECTS.at(-1)!,
    name = last.path.split('/')[2]!,
    t = tray(page, 'projects'),
    chosen = t.locator('[role=tab][aria-selected=true]');
  await page.goto('/?no-kitchen');
  await expect(page.locator('body')).toHaveAttribute('data-kitchen', 'failed'); // now the plain menu has replaced the bar
  await page.getByRole('link', { name: 'Projects' }).click();
  await expect(page).toHaveURL(/#projects$/);
  for (const p of [...PROJECTS].slice(1)) await t.getByRole('tab', { name: p.title }).click();
  if (PROJECTS.length > 1) await expect(page).toHaveURL(new RegExp(`#projects/${name}$`));
  await page.evaluate(() => {
    history.back();
  });
  await expect(t).toBeHidden(); // one step, however many projects were looked at
  await expect(page).not.toHaveURL(/#/);
  await page.goto(`/#projects/${name}`);
  await expect(chosen).toHaveText(last.title);
  await page.reload();
  await expect(chosen).toHaveText(last.title);
  await page.goto('/?no-kitchen');
  await page.goto('/?no-kitchen#projects/no-such-project');
  await expect(t).toBeVisible();
  await expect(chosen).toHaveText(PROJECTS[0]!.title);
});
test('someone who comes to read a section does not wait for the kitchen', async ({ page }) => {
  needsGraphics();
  const heavy: string[] = [];
  page.on('request', (r) => {
    if (/food\.|look\.pack|-skin\.webp/.test(r.url())) heavy.push(r.url());
  });
  await page.goto('/?inspect#projects');
  await expect(tray(page, 'projects')).toBeVisible();
  await page.waitForTimeout(1500);
  expect(heavy).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(tray(page, 'projects')).toBeHidden();
  await expect(page.locator('body')).toHaveAttribute('data-kitchen', 'ready', { timeout: 30_000 });
  expect(heavy.length).toBeGreaterThan(0);
});
test('everything runs under the security rules meant for the host', async ({ page }) => {
  const policy = /Content-Security-Policy: (.+)/.exec(readFileSync('public/_headers', 'utf8'))![1]!,
    said: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') said.push(m.text());
  });
  page.on('pageerror', (e) => said.push(e.message));
  await page.route(
    (u) => u.pathname.endsWith('/'),
    async (r) => {
      const a = await r.fetch();
      await r.fulfill({ response: a, headers: { ...a.headers(), 'content-security-policy': policy } });
    },
  );
  await enter(page);
  await chop(page, 'cheese');
  await expect(tray(page, 'experience')).toBeVisible();
  await page.goto(PROJECTS[0]!.path);
  await expect(page.locator('h1')).toBeVisible();
  // the rules are really in force: a script nobody listed must not run
  expect(said).toEqual([]);
  await page.evaluate(() => {
    const s = document.createElement('script');
    s.textContent = 'window.stranger = true';
    document.body.append(s);
  });
  expect(await page.evaluate(() => 'stranger' in window)).toBe(false);
});
