import { describe, expect, it } from 'vitest';
import { BOARD, PROPS, PROP_SIZE, spreadOf, type PropName } from '../../src/kitchen/config';
import { faceMap, girthOf, STATIONS } from '../../src/kitchen/cut/face';
import { INGREDIENTS } from '../../src/kitchen/ingredients/registry';
import { models } from './models';

describe('the insides of food', () => {
  it('knows the middle and size of every food along its core', () => {
    for (const f of INGREDIENTS)
      for (const s of f.models.flatMap((m) => models[m]!)) {
        const g = girthOf(s, f.inside.core),
          [a, b, c] = g.axis;
        expect(g.rows).toHaveLength(STATIONS);
        expect(g.rows.flat().every(Number.isFinite), f.id).toBe(true);
        const dot = (u: readonly number[], v: readonly number[]): number =>
          u[0]! * v[0]! + u[1]! * v[1]! + u[2]! * v[2]!;
        for (const [u, v] of [
          [a, b],
          [b, c],
          [a, c],
        ] as const)
          expect(dot(u, v), f.id).toBeCloseTo(0, 5);
        for (let i = 0; i < s.pos.length; i += 3) {
          const x = (dot([s.pos[i]!, s.pos[i + 1]!, s.pos[i + 2]!], a) - g.x0) / g.long;
          expect(x).toBeGreaterThan(-1e-4);
          expect(x).toBeLessThan(1 + 1e-4);
        }
      }
  });
  it('tells cuts along the core from cuts across it', () => {
    const across = faceMap('grain', { n: [1, 0, 0], d: 0 }, [1, 0, 0], 0.4),
      slant = faceMap('grain', { n: [0.6, 0.8, 0], d: 0 }, [1, 0, 0], 0.4),
      along = faceMap('grain', { n: [0, 1, 0], d: 0 }, [1, 0, 0], 0.4);
    expect(across([0, 0, 0])).toEqual([0.4, 0]);
    expect(slant([0, 0, 0])).toEqual([0.4, 1]);
    expect(along([0, 0, 0])).toEqual([0.4, 1]);
  });
});
describe('things beside the board', () => {
  it('stand clear of the board and inside the picture on any wide screen', () => {
    for (const half of [8.05, 8.36, 8.9, 9.6, 10.5, 13])
      for (const [id, p] of Object.entries(PROPS.desktop) as [PropName, { x: number; scale: number }][]) {
        const x = Math.abs(p.x) + spreadOf('desktop', half),
          w = PROP_SIZE[id].half[0] * p.scale;
        expect(x - w, `${id} at ${half}`).toBeGreaterThan(BOARD.desktop[0] / 2 + 0.05);
        expect(x + w, `${id} at ${half}`).toBeLessThan(half);
      }
    expect(spreadOf('portrait', 12)).toBe(0);
  });
});
