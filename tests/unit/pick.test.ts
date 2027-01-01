import { beforeAll, describe, expect, it } from 'vitest';
import { rayHit } from '../../src/kitchen/cut/solid';
import { Skin } from '../../src/kitchen/fish/pose';
import { profileOf } from '../../src/kitchen/ingredients/registry';
import { conj, rotate, sub, type Vec3 } from '../../src/kitchen/math';
import { Physics } from '../../src/kitchen/physics/world';
import { Random } from '../../src/kitchen/random';
import type { Kitchen } from '../../src/kitchen/sim';
import { make, run } from './bench';

beforeAll(() => Physics.load());
const { scale } = profileOf('fish').place.desktop;
/** What a ray meets when every triangle of everything is tried, with no short cuts. */
function slowly(k: Kitchen, o: Vec3, d: Vec3): string {
  let best = Infinity,
    what = 'nothing';
  for (const p of k.pieces.values())
    for (const s of p.solids) {
      const t = rayHit(s, rotate(conj(p.q), sub(o, p.p)), rotate(conj(p.q), d));
      if (t < best) [best, what] = [t, String(p.id)];
    }
  const f = k.fish;
  if (f) {
    const whole = new Skin(f.rest, f.mid, scale);
    whole.update(f.pose);
    for (const s of whole.solids) {
      const t = rayHit(s, rotate(conj(f.q), sub(o, f.p)), rotate(conj(f.q), d));
      if (t < best) [best, what] = [t, 'fish'];
    }
  }
  return what;
}
/** Shoots rays from the eye at the whole board and a little beside it. */
function compare(k: Kitchen, seed: number): { wrong: number; fish: number } {
  const r = new Random(seed);
  let wrong = 0,
    fish = 0;
  for (let i = 0; i < 500; i++) {
    const at: Vec3 = [r.range(-7, 7), r.range(-4.5, 4.5), 0],
      l = Math.hypot(at[0], at[1], 34),
      o: Vec3 = [0, 0, 34],
      d: Vec3 = [at[0] / l, at[1] / l, -34 / l],
      want = slowly(k, o, d),
      hit = k.pick(o, d),
      got = hit.on === 'food' ? String(hit.piece.id) : hit.on === 'fish' ? 'fish' : 'nothing';
    if (want === 'fish') fish++;
    if (want !== got) wrong++;
  }
  return { wrong, fish };
}
describe('finding what the pointer is on', () => {
  it('gives the same answer as trying everything, whatever shape the fish is in', () => {
    const k = make(4);
    k.forceCatch = false;
    run(k, 0.7);
    const still = compare(k, 1);
    expect(still.wrong).toBe(0);
    expect(still.fish).toBeGreaterThan(20);
    k.press({ on: 'fish', at: k.fish!.p });
    let seen = 0;
    for (let i = 0; i < 8; i++) {
      run(k, 0.09);
      const r = compare(k, 2 + i);
      expect(r.wrong, `moment ${i}`).toBe(0);
      seen += r.fish;
    }
    expect(seen).toBeGreaterThan(100);
  });
});
describe('the skin of the fish', () => {
  it('ends up the same when it only follows the breath as when it is made anew', () => {
    const k = make(5),
      f = k.fish!;
    run(k, 1);
    const { bent } = f.skin;
    for (let i = 0; i < 12; i++) {
      run(k, 0.1);
      f.skin.update(f.pose);
      const whole = new Skin(f.rest, f.mid, scale);
      whole.update(f.pose);
      let off = 0;
      f.skin.solids.forEach((s, w) => {
        s.pos.forEach((v, j) => (off = Math.max(off, Math.abs(v - whole.solids[w]!.pos[j]!))));
        s.nor.forEach((v, j) => (off = Math.max(off, Math.abs(v - whole.solids[w]!.nor[j]!))));
      });
      expect(off).toBeLessThan(1e-4); // a hundredth of a pixel
    }
    expect(f.skin.bent).toBe(bent); // it lay still, so nothing but the chest was ever moved
    expect(f.skin.breathed).toBeGreaterThan(5);
  });
});
