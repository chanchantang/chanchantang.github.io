import { beforeAll, describe, expect, it } from 'vitest';
import { BREAK_AFTER, before, halvesOf, moved } from '../../src/kitchen/board';
import { BOARD } from '../../src/kitchen/config';
import type { SimEvent } from '../../src/kitchen/events';
import { rotate } from '../../src/kitchen/math';
import { Physics } from '../../src/kitchen/physics/world';
import type { Kitchen } from '../../src/kitchen/sim';
import { make, run } from './bench';

beforeAll(async () => {
  await Physics.load();
});
const area = (p: [number, number][]): number =>
  p.reduce((a, q, i) => {
    const n = p[(i + 1) % p.length]!;
    return a + q[0] * n[1] - n[0] * q[1];
  }, 0) / 2;
const strike = (k: Kitchen, x: number, y: number, times: number, all: SimEvent[]): void => {
  for (let i = 0; i < times; i++) {
    k.press({ on: 'board', at: [x, y, 0] }, { yaw: 3 });
    run(k, 0.45, () => all.push(...k.events.splice(0)));
  }
};

describe('the board', () => {
  it('wears deeper with every blow on one spot, and breaks in two at the last', () => {
    const k = make(2),
      all: SimEvent[] = [];
    run(k, 0.2);
    strike(k, -1.05, 0.25, BREAK_AFTER - 1, all);
    expect(k.broken).toBeNull();
    const levels = all.flatMap((e) => (e.type === 'wear' ? [e.spot.level] : []));
    expect(levels.length).toBe(BREAK_AFTER - 2);
    expect(levels.every((v, i) => !i || v > levels[i - 1]!)).toBe(true);
    strike(k, -1.05, 0.25, 1, all);
    expect(k.broken).not.toBeNull();
    expect(all.filter((e) => e.type === 'break')).toHaveLength(1);
    run(k, 4, () => all.push(...k.events.splice(0)));
    for (const p of k.pieces.values()) {
      expect(Math.abs(p.p[0])).toBeLessThan(BOARD.desktop[0] / 2 + 0.2);
      if (Math.abs(p.p[0] + 1.05) > 1.4) {
        let low = 9;
        for (const s of p.solids)
          for (let i = 0; i < s.pos.length; i += 3)
            low = Math.min(low, p.p[2] + rotate(p.q, [s.pos[i]!, s.pos[i + 1]!, s.pos[i + 2]!])[2]);
        expect(low, `${p.food.id} rests on its half`).toBeGreaterThan(-0.2);
      }
    }
    expect(k.rescues).toBe(0);
    expect(all.some((e) => e.type === 'open')).toBe(false); // nothing was cut, so nothing opens
    strike(k, -1.05, 0.25, 4, all);
    expect(all.filter((e) => e.type === 'break')).toHaveLength(1);
    k.reset();
    expect(k.broken).toBeNull();
    expect(k.spots).toHaveLength(0);
  });
  it('does not mind blows here and there', () => {
    const k = make(2),
      all: SimEvent[] = [];
    run(k, 0.2);
    for (let i = 0; i < BREAK_AFTER; i++) strike(k, i % 2 ? -1.05 : -1.9, 0.25, 1, all);
    expect(k.broken).toBeNull();
  });
  it('splits into two whole halves wherever and however it is hit', () => {
    for (const l of ['desktop', 'portrait'] as const)
      for (const yaw of [-40, 3, 60, 90])
        for (const [fx, fy] of [
          [0, 0],
          [0.9, 0.9],
          [-0.9, 0.3],
          [0.2, -0.9],
        ] as const) {
          const [w, h] = BOARD[l],
            [a, b] = halvesOf(l, { x: fx * (w / 2 - 0.8), y: fy * (h / 2 - 0.8), yaw, seed: 1.7 }),
            A = area(a.outline),
            B = area(b.outline),
            what = `${l} ${yaw} ${fx},${fy}`;
          expect(A, what).toBeGreaterThan(0.3);
          expect(B, what).toBeGreaterThan(0.3);
          expect(Math.abs(A + B - (w * h - (4 - Math.PI) * 0.42 ** 2)), what).toBeLessThan(0.3);
          const [x, y] = moved(a, 1, 2),
            [u, v] = before(a, x, y);
          expect(u).toBeCloseTo(1, 6);
          expect(v).toBeCloseTo(2, 6);
        }
  });
});
