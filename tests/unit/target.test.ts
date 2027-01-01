import { beforeAll, describe, expect, it } from 'vitest';
import { Physics } from '../../src/kitchen/physics/world';
import type { SimEvent } from '../../src/kitchen/events';
import { at, cuttable, make, run } from './bench';

beforeAll(async () => {
  await Physics.load();
});
const opens = (all: SimEvent[]): string[] => all.flatMap((e) => (e.type === 'open' ? [e.food] : []));

describe('one cut is about one thing', () => {
  it('opens only the food that is under the blade the most', () => {
    // the eggplant is clicked, and the blade also reaches the fish or the carrot
    for (const f of cuttable)
      for (let s = 1; s <= 3; s++) {
        const k = make(s),
          all: SimEvent[] = [],
          p = k.piecesOf(f.id)[0]!.p;
        k.forceCatch = false;
        run(k, 0.2);
        at(k, p[0], p[1]);
        run(k, 2.5, () => all.push(...k.events.splice(0)));
        expect(opens(all)).toEqual([f.id]);
      }
  });
  it('opens nothing when the knife is mostly on the fish, even if it also cuts into the tomato', () => {
    const k = make(3),
      all: SimEvent[] = [];
    k.forceCatch = false;
    run(k, 0.2);
    const t = k.piecesOf('tomato')[0]!,
      f = k.fish!;
    k['physics'].place(f.body, [t.p[0] - 0.2, t.p[1] - 1.7, f.p[2]], f.q);
    run(k, 0.3);
    k.press({ on: 'fish', at: [t.p[0] - 0.2, t.p[1] - 1.5, 0.5] }, { yaw: 3 });
    run(k, 2.5, () => all.push(...k.events.splice(0)));
    expect(all.some((e) => e.type === 'dodge')).toBe(true);
    expect(opens(all)).toEqual([]);
  });
  it('opens the food later all the same, when it is cut on purpose', () => {
    const k = make(3),
      all: SimEvent[] = [];
    k.forceCatch = false;
    run(k, 0.2);
    const t = k.piecesOf('tomato')[0]!.p;
    at(k, t[0], t[1]);
    run(k, 2, () => all.push(...k.events.splice(0)));
    expect(opens(all)).toEqual(['tomato']);
  });
});
