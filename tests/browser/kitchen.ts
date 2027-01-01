import { readdirSync, readFileSync } from 'node:fs';
import { expect, test as base, type Page } from '@playwright/test';
import type { KitchenApp } from '../../src/kitchen';
import type { FoodId } from '../../src/kitchen';

/** Every page is silent while tested: whatever is sent to the speakers goes through a volume of zero instead. */
export const test = base.extend<{ hush: void }>({
  hush: [
    async ({ context }, use) => {
      await context.addInitScript(() => {
        if (!('AudioNode' in window)) return;
        const connect = AudioNode.prototype.connect as (this: AudioNode, ...a: unknown[]) => unknown;
        (AudioNode.prototype as unknown as { connect: unknown }).connect = function (
          this: AudioNode,
          to: unknown,
          ...rest: unknown[]
        ) {
          if (to instanceof AudioDestinationNode) {
            const g = this.context.createGain();
            g.gain.value = 0;
            connect.call(g, to);
            return connect.call(this, g);
          }
          return connect.call(this, to, ...rest);
        };
      });
      await use();
    },
    { auto: true },
  ],
});
export { expect };

/** The projects as they are written in the content folder, in the order the site shows them. Tests must not name one. */
export const PROJECTS = readdirSync('src/content/projects')
  .filter((f) => f.endsWith('.md'))
  .map((f) => {
    const text = readFileSync(`src/content/projects/${f}`, 'utf8'),
      field = (name: string): string =>
        new RegExp(`^${name}: *(.+)$`, 'm')
          .exec(text)![1]!
          .trim()
          .replace(/^(["'])(.*)\1$/, '$2');
    return { path: `/projects/${f.slice(0, -3)}/`, title: field('title'), order: Number(field('order')) };
  })
  .sort((a, b) => a.order - b.order);

declare global {
  interface Window {
    kitchen: KitchenApp;
  }
}

/** Opens the kitchen with fixed randomness and its insides reachable, then waits until it can be used. */
/** GitHub's computers have no graphics card and draw the kitchen so slowly that every test runs out of time. There, tests that need it are skipped. */
export const needsGraphics = (): void => {
  test.skip(!!process.env.CI, 'the kitchen needs a graphics card');
};
export async function enter(page: Page, query = '', hash = ''): Promise<void> {
  needsGraphics();
  await page.goto(`/?inspect&seed=7${query}${hash}`);
  await expect(page.locator('body')).toHaveAttribute('data-kitchen', 'ready', { timeout: 30_000 });
}
/** A place on the desktop board with nothing under any part of the knife. */
export const BARE = [-1.05, 0.25] as const;
/** Where a food is on screen right now. */
export const find = (page: Page, id: FoodId): Promise<[number, number]> =>
  page.evaluate((f) => {
    const k = window.kitchen,
      m = k.simulation.middleOf(f)!;
    return k.toScreen(m[0], m[1], m[2]);
  }, id);
export const spot = (page: Page, x: number, y: number): Promise<[number, number]> =>
  page.evaluate(([a, b]) => window.kitchen.toScreen(a!, b!), [x, y]);
/** Where the radio, bowl or cards stand on this screen. */
export const beside = (page: Page, id: 'radio' | 'bowl' | 'cards'): Promise<[number, number]> =>
  page.evaluate((i) => {
    const k = window.kitchen as unknown as {
        props: {
          boxOf(id: string): { min: { x: number; y: number; z: number }; max: { x: number; y: number; z: number } };
        };
      },
      { min, max } = k.props.boxOf(i);
    return window.kitchen.toScreen((min.x + max.x) / 2, (min.y + max.y) / 2, min.z);
  }, id);
export async function chop(page: Page, id: FoodId): Promise<[number, number]> {
  const at = await find(page, id);
  await page.mouse.move(...at, { steps: 3 });
  await page.mouse.down();
  await page.mouse.up();
  return at;
}
export const report = (page: Page) => page.evaluate(() => window.kitchen.report());
export const pieces = (page: Page, id: FoodId): Promise<number> =>
  page.evaluate((f) => window.kitchen.simulation.piecesOf(f).length, id);
export const tray = (page: Page, id: string) => page.locator(`dialog[data-window="${id}"]`);
/** Runs a callback every drawn frame for a while and returns the largest value it gave. */
export const peak = (page: Page, what: 'camera' | 'salt', ms: number): Promise<number> =>
  page.evaluate(
    ([w, t]) =>
      new Promise<number>((done) => {
        const k = window.kitchen as unknown as {
            camera: { position: { z: number } };
            props: { salt: { at: { z: number; home: number[] }[] } };
          },
          end = performance.now() + (t as number);
        let m = 0;
        const look = (): void => {
          m = Math.max(
            m,
            w === 'camera'
              ? Math.abs(k.camera.position.z - 34)
              : Math.max(...k.props.salt.at.map((g) => g.z - g.home[2]!)),
          );
          if (performance.now() < end) requestAnimationFrame(look);
          else done(m);
        };
        look();
      }),
    [what, ms] as const,
  );
