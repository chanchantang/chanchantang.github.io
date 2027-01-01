import { beforeAll, describe, expect, it } from 'vitest';
import { Physics } from '../../src/kitchen/physics/world';
import { at, make, run } from './bench';
import { Random } from '../../src/kitchen/random';
import type { SimEvent } from '../../src/kitchen/events';

beforeAll(async () => {
  await Physics.load();
});
describe('fish', () => {
  it('dodges, stays over the board from nose to tail and never jumps', () => {
    const k = make(21);
    k.forceCatch = false;
    const r = new Random(4);
    // at most 40 units a second is 0.33 a step, plus a little for being pushed; a jump through space would be far more
    let worst = 0,
      last = k.fish!.p,
      out = 0;
    for (let i = 0; i < 220; i++) {
      const p = k.fish!.p;
      k.press({ on: 'fish', at: [p[0] + r.range(-1.6, 1.6), p[1], 0.5] });
      run(k, 0.17, () => {
        const q = k.fish!.p;
        worst = Math.max(worst, Math.hypot(q[0] - last[0], q[1] - last[1], q[2] - last[2]));
        last = q;
        for (const x of [-2.1, 0, 2.6]) {
          const e = k.fish!['world'](x);
          if (Math.abs(e[0]) > 6.75 || Math.abs(e[1]) > 4.25 || e[2] < -0.15) out++;
        }
      });
    }
    run(k, 4);
    const s = k.fish!; // about 2 s after one dodge, up to 3.4 s after a long spam
    expect(out).toBe(0);
    expect(worst).toBeLessThan(0.45);
    expect(s.p[2]).toBeLessThan(2.8);
    expect(s.state).toBe('calm');
  });
  it('is caught about 5% of the time', () => {
    const k = make(2);
    let n = 0;
    for (let i = 0; i < 10000; i++) if (k.fish!.tryCatch()) n++;
    expect(n / 10000).toBeGreaterThan(0.045);
    expect(n / 10000).toBeLessThan(0.055);
  });
  it('becomes food when caught, and opens the easter egg', () => {
    const k = make(8);
    k.forceCatch = true;
    const events: SimEvent[] = [];
    at(k, -3.55, 2.05);
    run(k, 3, () => events.push(...k.events.splice(0)));
    expect(k.fish).toBeNull();
    expect(k.piecesOf('fish').length).toBeGreaterThan(2);
    expect(events.find((e) => e.type === 'open')).toMatchObject({ section: 'easter-egg' });
  });
});
