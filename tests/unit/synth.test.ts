import { describe, expect, it } from 'vitest';
import { Random } from '../../src/kitchen/random';
import { INGREDIENTS } from '../../src/kitchen/ingredients/registry';
import { LEVEL, RATE, SOUNDS, finish, loudness as heard, type SoundName } from '../../src/kitchen/audio/synth';

const make = (name: SoundName, seed: number): Float32Array => finish(SOUNDS[name](new Random(seed)));
const loudness = (a: Float32Array): number => Math.sqrt(a.reduce((s, v) => s + v * v, 0) / a.length);

/** The pitch in the middle of a sound as heard from a laptop: half of its strength lies below it, in Hz. Small speakers hardly play anything under 250 Hz, and the ear cares less about low sounds. */
export const middle = (a: Float32Array): number => {
  const e: number[] = [];
  let all = 0;
  for (let f = 45; f < 9000; f *= 1.06) {
    let c = 0,
      s = 0;
    for (let i = 0; i < a.length; i++) {
      c += a[i]! * Math.cos((2 * Math.PI * f * i) / RATE);
      s += a[i]! * Math.sin((2 * Math.PI * f * i) / RATE);
    }
    const small = (f / 250) ** 4,
      ear =
        ((12194 ** 2 * f ** 4) /
          ((f * f + 20.6 ** 2) * Math.sqrt((f * f + 107.7 ** 2) * (f * f + 737.9 ** 2)) * (f * f + 12194 ** 2))) **
        2,
      v = ((c * c + s * s) * f * ear * small) / (1 + small);
    e.push(v);
    all += v;
  }
  let sum = 0;
  for (let i = 0; i < e.length; i++) {
    sum += e[i]!;
    if (sum > all / 2) return 45 * 1.06 ** i;
  }
  return 9000;
};

/** How much a sound beeps, 0 to 1: whether the wave, without its low end, still repeats itself 5 to 12 ms later. Wood and crunches forget; a note does not. */
export const beep = (a: Float32Array): number => {
  const k = 1 - Math.exp((-2 * Math.PI * 600) / RATE),
    l = [0, 0, 0, 0],
    x = a.map((v) => {
      for (let i = 0; i < 4; i++) {
        l[i]! += k * (v - l[i]!);
        v -= l[i]!;
      }
      return v;
    });
  const n = Math.floor(0.02 * RATE);
  let worst = 0,
    all = 0;
  for (const v of x) all += v * v;
  for (let s = 0; s + 2 * n < x.length; s += n) {
    let e = 0;
    for (let i = 0; i < n; i++) e += x[s + i]! ** 2;
    if (e < all * 0.08) continue;
    for (let d = Math.floor(0.005 * RATE); d < 0.012 * RATE; d++) {
      let c = 0,
        f = 0;
      for (let i = 0; i < n; i++) {
        c += x[s + i]! * x[s + i + d]!;
        f += x[s + i + d]! ** 2;
      }
      worst = Math.max(worst, (c / Math.sqrt(e * f + 1e-12)) * Math.min(1, Math.sqrt(f / e)));
    }
  }
  return worst;
};
describe('kitchen sounds', () => {
  it('nothing beeps', () => {
    const note = new Float32Array(9000).map((_, i) => Math.sin(i * 0.17) * Math.exp(-i / 1800));
    expect(beep(note)).toBeGreaterThan(0.75);
    for (const name of Object.keys(SOUNDS) as SoundName[])
      for (const seed of [1, 2, 3]) expect(beep(make(name, seed)), name).toBeLessThan(0.55);
  });
  for (const name of Object.keys(SOUNDS) as SoundName[])
    it(`${name} is audible, clean and never the same twice`, () => {
      const a = make(name, 1),
        b = make(name, 2);
      expect(a.every(Number.isFinite)).toBe(true);
      expect(Math.max(...a.map(Math.abs))).toBeLessThanOrEqual(1);
      expect(loudness(a)).toBeGreaterThan(0.02);
      expect(Math.abs(a[0]!)).toBeLessThan(0.01);
      expect(Math.abs(a.at(-1)!)).toBeLessThan(0.01);
      const n = Math.min(a.length, b.length);
      let d = 0;
      for (let i = 0; i < n; i++) d += Math.abs(a[i]! - b[i]!);
      expect(d / n).toBeGreaterThan(0.005);
      expect([...make(name, 1).slice(0, 500)]).toEqual([...a.slice(0, 500)]);
    });
  it('every sound is equally loud before its volume is set', () => {
    for (const name of Object.keys(SOUNDS) as SoundName[])
      for (const seed of [1, 2, 3]) expect(Math.abs(heard(make(name, seed)) - LEVEL), name).toBeLessThan(1);
  });
  it('every food has its own cutting sound', () => {
    const used = INGREDIENTS.map((i) => i.sound.cut);
    expect(used.every((s) => s in SOUNDS)).toBe(true);
    expect(new Set(used).size).toBe(used.length);
  });
  it('fish, tomato and wood stay low and warm', () => {
    for (const [name, most] of [
      ['slide', 600],
      ['wet', 600],
      ['slap', 400],
      ['land', 400],
      ['knock', 400],
    ] as const)
      for (const seed of [1, 2, 3]) expect(middle(make(name, seed)), name).toBeLessThan(most);
  });
  it('wet and heavy food sounds dull, green onion the brightest', () => {
    const b = Object.fromEntries(
      (['wet', 'soft', 'crack', 'thud', 'tick', 'slide'] as const).map((s) => [s, middle(make(s, 3))]),
    );
    for (const low of ['wet', 'thud', 'slide'] as const)
      for (const high of ['soft', 'crack', 'tick'] as const)
        expect(b[low], `${low} under ${high}`).toBeLessThan(b[high]!);
    expect(Math.max(...Object.values(b))).toBe(b.tick);
  });
});
