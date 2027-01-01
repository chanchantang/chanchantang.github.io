import { beforeAll, describe, expect, it } from 'vitest';
import { Physics } from '../../src/kitchen/physics/world';
import { at, cuttable, make, run } from './bench';
import { openEdges } from '../../src/kitchen/cut/solid';
import type { SimEvent } from '../../src/kitchen/events';
import type { Kitchen } from '../../src/kitchen/sim';
import { viewDrop } from '../../src/kitchen/thump/heat';

beforeAll(async () => {
  await Physics.load();
});
const spot: Record<string, [number, number]> = {
  tomato: [1.25, 1.95],
  eggplant: [-3.4, -1.75],
  carrot: [0.52, -1.4],
  cheese: [4.75, 1.8],
  scallion: [4.1, -1.85],
};

describe('kitchen', () => {
  it('leaves whole food where it was put', () => {
    const k = make(),
      before = [...k.pieces.values()].map((p) => p.p);
    run(k, 2);
    [...k.pieces.values()].forEach((p, i) => {
      expect(Math.hypot(p.p[0] - before[i]![0], p.p[1] - before[i]![1])).toBeLessThan(0.02);
    });
  });
  for (const f of cuttable)
    it(`${f.id}: first click cuts it, opens ${f.section}, and everything settles`, () => {
      const k = make(3),
        events: SimEvent[] = [];
      at(k, ...spot[f.id]!);
      run(k, 4, () => events.push(...k.events.splice(0)));
      const n = k.piecesOf(f.id).length,
        open = events.find((e) => e.type === 'open'),
        contact = events.find((e) => e.type === 'contact');
      expect(n).toBeGreaterThan(f.models.length);
      expect(open).toMatchObject({ section: f.section });
      expect(contact).toMatchObject({ on: 'food', food: f.id });
      for (const p of k.piecesOf(f.id)) {
        expect(p.p[2]).toBeGreaterThan(0);
        expect(p.p[2]).toBeLessThan(1.6);
        for (const s of p.solids) expect(openEdges(s)).toBe(0);
      }
      expect(k.rescues).toBe(0);
    });
  it('is still for calm cuts and shakes hard for rapid ones', () => {
    const calm = make(),
      quick = make(),
      drop = (k: Kitchen, gap: number, n: number): number => {
        let m = 0;
        for (let i = 0; i < n; i++) {
          at(k, -1.6, 0.3);
          run(k, gap, () => {
            m = Math.max(m, viewDrop(k.waves, k.time));
          });
        }
        return m;
      };
    expect(drop(calm, 0.45, 6)).toBe(0);
    expect(drop(quick, 0.2, 8)).toBeGreaterThan(0.5);
  });
  it('replays exactly from the same seed', () => {
    const go = (): string => {
      const k = make(11);
      at(k, -3.4, -1.75);
      run(k, 1);
      at(k, -3.55, 2.05);
      run(k, 1.5);
      return JSON.stringify([...k.pieces.values()].map((p) => p.p)) + JSON.stringify(k.fish?.p);
    };
    expect(go()).toBe(go());
  });
  it('slices part as they are cut, not all at the end', () => {
    for (const f of ['tomato', 'eggplant', 'carrot', 'scallion']) {
      const k = make(6);
      at(k, ...spot[f]!);
      const c = k.chop!;
      expect(c.hits.length, f).toBeGreaterThan(1);
      let first = 0,
        second = 0;
      run(k, 1, () => {
        const n = k.piecesOf(f as 'tomato').length;
        if (!first && k.time >= c.hits[0]!) first = n;
        if (!second && k.time >= c.hits[1]!) second = n;
      });
      expect(first, f).toBeGreaterThan(f === 'scallion' ? 4 : 1);
      expect(second, f).toBeGreaterThan(first);
      expect(k.piecesOf(f as 'tomato').length, f).toBeGreaterThanOrEqual(second + (c.hits.length > 2 ? 1 : 0));
    }
  });
  it('the blade is through the food before it reaches the board, and lifts clear between strokes', () => {
    for (const f of ['tomato', 'eggplant', 'carrot']) {
      const k = make(6);
      at(k, ...spot[f]!);
      const c = k.chop!,
        g = k as unknown as { grip(): { lift: number } };
      let high = 0;
      expect(c.enter[0]!).toBeLessThan(c.hits[0]!);
      run(k, 1, () => {
        if (k.chop === c && k.time > c.hits[0]! && k.time < c.enter[1]!) high = Math.max(high, g.grip().lift);
      });
      expect(high, f).toBeGreaterThan(c.top[1]!);
    }
  });
});
