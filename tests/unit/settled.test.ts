import { writeFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { Physics } from '../../src/kitchen/physics/world';
import settled from '../../src/kitchen/settled.json';
import { Kitchen } from '../../src/kitchen/sim';
import { models } from './models';
import { run } from './bench';

beforeAll(() => Physics.load());

const LAYOUTS = ['desktop', 'portrait'] as const,
  /** lets the food find its balance, the slow way */
  find = (layout: (typeof LAYOUTS)[number]): number[][] => {
    const k = new Kitchen(models, layout, 1, null);
    return [...k.pieces.values()].map((p) => [...p.p, ...p.q].map((v) => +v.toFixed(6)));
  };

describe('where whole food lies', () => {
  it.runIf(process.env.SETTLE)('is written down', () => {
    const rows = LAYOUTS.map(
      (l) =>
        `  "${l}": [\n${find(l)
          .map((r) => `    [${r.join(', ')}]`)
          .join(',\n')}\n  ]`,
    );
    writeFileSync('src/kitchen/settled.json', `{\n${rows.join(',\n')}\n}\n`);
  });
  it.skipIf(process.env.SETTLE).each(LAYOUTS)('is still right for %s', (layout) => {
    const now = find(layout);
    expect(settled[layout]).toHaveLength(now.length);
    now.forEach((row, i) => {
      row.forEach((v, j) => {
        // if this fails, the food or the board has changed: run `SETTLE=1 npx vitest run tests/unit/settled.test.ts`
        expect(Math.abs(v - settled[layout][i]![j]!), `piece ${i}, number ${j}`).toBeLessThan(0.002);
      });
    });
  });
  it.each(LAYOUTS)('stays just there, also after a fresh start, and can be found with a ray (%s)', (layout) => {
    const k = new Kitchen(models, layout, 5);
    for (const round of ['first', 'again']) {
      const was = [...k.pieces.values()].map((p) => [...p.p]);
      for (const p of k.pieces.values())
        expect(k.pick([p.p[0], p.p[1], 30], [0, 0, -1]), `${round} ${p.food.id}`).toMatchObject({ on: 'food' });
      run(k, 2);
      // the fish lands at once and frees what lies near it. A round tomato may then roll on by a hair: 0.01 is less than half a pixel
      [...k.pieces.values()].forEach((p, i) => {
        expect(Math.hypot(...p.p.map((v, e) => v - was[i]![e]!)), `${round} ${p.food.id}`).toBeLessThan(0.01);
      });
      k.reset();
    }
  });
});
