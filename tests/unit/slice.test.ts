import { describe, expect, it } from 'vitest';
import { slice } from '../../src/kitchen/cut/slice';
import { boxOf, massOf, openEdges, type Solid } from '../../src/kitchen/cut/solid';
import { dot, unit, type Vec3 } from '../../src/kitchen/math';
import { Random } from '../../src/kitchen/random';
import { models } from './models';

const face = (): [number, number] => [0, 0];
const plane = (s: Solid, r: Random): { n: Vec3; d: number } => {
  const b = boxOf([s]),
    n = unit([r.gauss(), r.gauss(), r.gauss() * 0.3]),
    p = [0, 1, 2].map((k) => r.range(b.lo[k]!, b.hi[k]!)) as Vec3;
  return { n, d: dot(n, p) };
};
const bodies: [string, Solid, number][] = [
  ...['tomato', 'eggplant', 'carrot', 'cheese', 'fish'].map((n): [string, Solid, number] => [n, models[n]![0]!, 200]),
  ['onion stalk', models.stalk0![0]!, 200],
  ['onion leaf', models.stalk0![1]!, 200],
  ['stem', models.tomato![7]!, 200],
  ['fin', models.fish![2]!, 100],
];

describe('slicer', () => {
  for (const [name, solid, tries] of bodies)
    it(`${name}: ${tries} random cuts stay closed and keep their volume`, () => {
      expect(openEdges(solid)).toBe(0);
      const r = new Random(7),
        whole = massOf(solid).volume;
      expect(whole).toBeGreaterThan(0);
      let failed = 0,
        worst = 0;
      for (let i = 0; i < tries; i++) {
        const h = slice(solid, plane(solid, r), face);
        if (!h) {
          failed++;
          continue;
        }
        let sum = 0;
        for (const half of [h.below, h.above])
          if (half) {
            expect(openEdges(half)).toBe(0);
            sum += massOf(half).volume;
          }
        worst = Math.max(worst, Math.abs(sum - whole) / whole);
      }
      expect(failed).toBe(0);
      expect(worst).toBeLessThan(0.005);
    });

  it('keeps cutting the same food into small pieces', () => {
    const r = new Random(3);
    let failed = 0,
      cuts = 0;
    for (const n of ['tomato', 'eggplant', 'cheese', 'fish']) {
      let pile = [models[n]![0]!];
      for (let round = 0; round < 5; round++)
        pile = pile.flatMap((s) => {
          const h = slice(s, plane(s, r), face);
          cuts++;
          if (!h) {
            failed++;
            return [s];
          }
          return [h.below, h.above].filter((x): x is Solid => !!x);
        });
      const sum = pile.reduce((a, s) => a + massOf(s).volume, 0),
        whole = massOf(models[n]![0]!).volume;
      expect(Math.abs(sum - whole) / whole).toBeLessThan(0.005);
      for (const s of pile) expect(openEdges(s)).toBe(0);
    }
    expect(failed / cuts).toBeLessThan(0.02);
  });

  it('cuts a full food quickly', () => {
    const s = models.eggplant![0]!,
      t = performance.now();
    for (let i = 0; i < 20; i++) slice(s, { n: [1, 0, 0], d: -1 + i * 0.1 }, face);
    const each = (performance.now() - t) / 20;
    console.log('eggplant cut', each.toFixed(2), 'ms');
    expect(each).toBeLessThan(25);
  });
});
