import { beforeAll, expect, it } from 'vitest';
import { Physics } from '../../src/kitchen/physics/world';
import { Random } from '../../src/kitchen/random';
import { at, cuttable, make, run } from './bench';

beforeAll(async () => {
  await Physics.load();
});
for (const f of cuttable)
  it.concurrent(`${f.id} can be cut down into small pieces, within limits`, async () => {
    const k = make(5),
      r = new Random(9);
    for (let i = 0; i < 16; i++) {
      const list = k.piecesOf(f.id),
        p = list[r.int(list.length)]!;
      at(k, p.p[0], p.p[1]);
      run(k, 0.7);
    }
    run(k, 1);
    const n = k.piecesOf(f.id).length;
    expect(n).toBeGreaterThan(6);
    expect(n).toBeLessThanOrEqual(f.cut.maxPieces);
    for (const p of k.pieces.values()) {
      expect(Math.abs(p.p[0])).toBeLessThan(6.7);
      expect(Math.abs(p.p[1])).toBeLessThan(4.2);
    }
    expect(k.rescues).toBe(0);
  });
