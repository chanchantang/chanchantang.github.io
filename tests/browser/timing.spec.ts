import { chromium, expect, test } from '@playwright/test';

// Anything else running at the same time would be measured too, so this file runs after all the others.
test.describe.configure({ mode: 'default' }); // one after another
test('a first visit never freezes for long', async ({ baseURL }) => {
  test.skip(!!process.env.CI, 'the time means nothing without a graphics card');
  // a new browser, because one that has been here before keeps the compiled graphics programs; silent, like all others
  const b = await chromium.launch({
    channel: 'msedge',
    args: ['--mute-audio', '--enable-gpu', '--ignore-gpu-blocklist'],
  });
  try {
    const page = await b.newPage({ baseURL: baseURL!, viewport: { width: 1440, height: 900 } });
    await page.addInitScript(() => {
      const w = window as unknown as { longest: number };
      w.longest = 0;
      new PerformanceObserver((l) => {
        for (const e of l.getEntries()) w.longest = Math.max(w.longest, e.duration);
      }).observe({ type: 'longtask', buffered: true });
    });
    await page.goto('/');
    await expect(page.locator('body')).toHaveAttribute('data-kitchen', 'ready', { timeout: 30_000 });
    await page.waitForTimeout(500);
    const longest = await page.evaluate(() => (window as unknown as { longest: number }).longest);
    console.log(`longest freeze on a first visit: ${Math.round(longest)} ms`);
    expect(longest).toBeLessThan(800);
  } finally {
    await b.close();
  }
});
for (const [what, args] of [
  ['switched off', ['--disable-gpu']],
  // here the browser says it has graphics, but the processor draws them
  ['far too slow', ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']],
] as const)
  test(`with graphics ${what}, the plain menu comes and is quick`, async ({ baseURL }) => {
    test.skip(!!process.env.CI, 'every browser there draws without a graphics card');
    const b = await chromium.launch({ channel: 'msedge', args: ['--mute-audio', ...args] });
    try {
      const page = await b.newPage({ baseURL: baseURL!, viewport: { width: 1366, height: 768 } });
      await page.goto('/');
      const about = page.locator('.menu').getByRole('link', { name: 'About me' });
      await expect(about).toBeVisible({ timeout: 25_000 });
      const since = Date.now();
      await about.click();
      await expect(page.locator('#window-about')).toBeVisible();
      expect(Date.now() - since).toBeLessThan(1500);
    } finally {
      await b.close();
    }
  });
