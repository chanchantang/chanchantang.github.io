import { beforeAll, expect, it } from 'vitest';
import { Physics } from '../../src/kitchen/physics/world';
import { at, cuttable, make, run } from './bench';

beforeAll(async () => {
  await Physics.load();
});
for (const f of cuttable)
  it(`${f.id} can be dragged across the board and back`, () => {
    const k = make(3);
    run(k, 0.3);
    const p = k.piecesOf(f.id)[0]!,
      home = p.p,
      n = k.pieces.size;
    expect(k.grab(p, p.p)).toBe(true);
    for (const [x, y] of [
      [-3, 0],
      [3, 2],
      [0, -2.5],
      [home[0], home[1]],
      [0.4, 0.3],
    ] as const) {
      k.carry(x, y);
      run(k, 0.9, () => {
        for (const o of k.pieces.values()) {
          expect(Math.abs(o.p[0])).toBeLessThan(6.6);
          expect(Math.abs(o.p[1])).toBeLessThan(4.1);
          expect(o.p[2]).toBeGreaterThan(-0.05);
          expect(o.p[2]).toBeLessThan(4);
        }
      });
      expect(Math.hypot(p.p[0] - x, p.p[1] - y)).toBeLessThan(1.2);
    }
    k.letGo();
    run(k, 3);
    expect(k.inHand).toBeNull();
    expect(k.pieces.size).toBe(n);
    expect(k.rescues).toBe(0);
    expect(k.awake).toBeLessThanOrEqual(1);
  });
it('nothing can be picked up while the knife is in it, and starting fresh empties the hand', () => {
  const k = make(3);
  run(k, 0.3);
  const p = k.piecesOf('carrot')[0]!;
  at(k, p.p[0], p.p[1]);
  run(k, 0.02);
  expect(k.grab(p, p.p)).toBe(false);
  run(k, 2);
  const q = k.piecesOf('tomato')[0]!;
  expect(k.grab(q, q.p)).toBe(true);
  k.reset();
  expect(k.inHand).toBeNull();
  run(k, 0.5);
  k.letGo();
  expect(k.piecesOf('tomato')).toHaveLength(1);
});
it('a slow click cuts food where it lay, not in the air', () => {
  const ends = [false, true].map((slow) => {
    const k = make(3);
    run(k, 0.3);
    const p = k.piecesOf('cheese')[0]!,
      at0 = p.p;
    if (slow) {
      k.grab(p, p.p);
      run(k, 0.12);
      k.letGo(true);
    }
    expect(p.p).toEqual(at0);
    k.press({ on: 'food', piece: p, at: at0 });
    run(k, 2);
    return k.piecesOf('cheese').map((o) => o.p);
  });
  expect(ends[1]).toHaveLength(ends[0]!.length);
  ends[0]!.forEach((p, i) => {
    expect(Math.hypot(p[0] - ends[1]![i]![0], p[1] - ends[1]![i]![1])).toBeLessThan(0.25);
  });
});
