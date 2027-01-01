import { beforeAll, expect, it } from 'vitest';
import { Physics } from '../../src/kitchen/physics/world';
import { make, run } from './bench';

beforeAll(() => Physics.load());

it('a press on food that would divide nothing still swings the knife, and the next one cuts', () => {
  const k = make(3),
    tomato = k.piecesOf('tomato')[0]!,
    inside = k as unknown as { aim: (...a: unknown[]) => object };
  const aim = inside.aim.bind(k);
  inside.aim = (...a) => ({ ...aim(...a), main: null, fish: false, cut: [] }); // as when the blade passes a hair beside it
  k.press({ on: 'food', piece: tomato, at: tomato.p });
  expect(k.events.find((e) => e.type === 'swing')).toMatchObject({ on: 'food', food: 'tomato', cuts: false });
  run(k, 1);
  expect(k.piecesOf('tomato')).toHaveLength(1);
  inside.aim = aim;
  k.press({ on: 'food', piece: tomato, at: tomato.p });
  run(k, 1);
  expect(k.piecesOf('tomato').length).toBeGreaterThan(1);
});
