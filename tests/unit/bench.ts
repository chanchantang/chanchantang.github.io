import { STEP } from '../../src/kitchen/config';
import { INGREDIENTS } from '../../src/kitchen/ingredients/registry';
import type { FoodId } from '../../src/kitchen/ingredients/types';
import { Random } from '../../src/kitchen/random';
import { Kitchen } from '../../src/kitchen/sim';
import { models } from './models';

export const make = (seed = 1): Kitchen => new Kitchen(models, 'desktop', seed);
export const run = (k: Kitchen, s: number, each?: () => void): void => {
  for (let i = 0; i < Math.round(s / STEP); i++) {
    k.step();
    each?.();
  }
};
export const at = (k: Kitchen, x: number, y: number): void => k.press(k.pick([x, y, 30], [0, 0, -1]));
export const cuttable = INGREDIENTS.filter((i) => i.id !== 'fish');

/** Cuts one food again and again. Returns the share of the later cuts that divided something, and how many pieces are left. */
export function endless(id: string, seed: number, cuts = 120): { share: number; left: number } {
  const k = make(seed),
    r = new Random(seed + 2);
  k.forceCatch = false;
  run(k, 0.2);
  let tries = 0,
    cut = 0;
  for (let i = 0; i < cuts; i++) {
    const list = k.piecesOf(id as FoodId).sort((a, b) => b.radius - a.radius),
      p = list[r.int(Math.min(6, list.length))]!,
      ids = new Set(k.pieces.keys());
    k.press({ on: 'food', piece: p, at: p.p });
    run(k, 0.4);
    k.events.length = 0;
    if (i > cuts / 2) {
      tries++;
      if ([...k.pieces.keys()].some((q) => !ids.has(q))) cut++;
    }
  }
  return { share: cut / tries, left: k.piecesOf(id as FoodId).length };
}
