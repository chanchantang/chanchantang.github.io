import { beforeAll, describe, expect, it } from 'vitest';
import { BLADE_COVER, EDGE } from '../../src/kitchen/knife/shape';
import { normalAt } from '../../src/kitchen/cut/pieces';
import { add, rotate, type Vec3 } from '../../src/kitchen/math';
import { Physics } from '../../src/kitchen/physics/world';
import { Random } from '../../src/kitchen/random';
import type { SimEvent } from '../../src/kitchen/events';
import type { Kitchen } from '../../src/kitchen/sim';
import { at, cuttable, make, run } from './bench';

beforeAll(async () => {
  await Physics.load();
});
const lowest = (k: Kitchen): number => {
  let m = 9;
  for (const p of k.pieces.values())
    for (const s of p.solids)
      for (let i = 0; i < s.pos.length; i += 3)
        m = Math.min(m, rotate(p.q, [s.pos[i]!, s.pos[i + 1]!, s.pos[i + 2]!])[2] + p.p[2]);
  return m;
};
const swings = (k: Kitchen): (SimEvent & { type: 'swing' })[] =>
  k.events.filter((e): e is SimEvent & { type: 'swing' } => e.type === 'swing');

describe('the whole knife counts', () => {
  it('cuts food the edge crosses, even when the click is on bare board', () => {
    const k = make(1),
      p = k.piecesOf('tomato')[0]!.p;
    run(k, 0.2);
    k.press({ on: 'board', at: [p[0] - 0.3, p[1] - 1.35, 0] }, { yaw: 3 });
    run(k, 1);
    expect(k.piecesOf('tomato').length).toBeGreaterThan(1);
  });
  it('cuts only once per click after the first cut', () => {
    for (const f of cuttable) {
      const k = make(4),
        p = k.piecesOf(f.id)[0]!.p;
      run(k, 0.2);
      at(k, p[0], p[1]);
      run(k, 2.5);
      expect(swings(k)[0]!.hits.length, f.id).toBeGreaterThanOrEqual(f.cut.strokes > 1 ? 2 : 1);
      for (let i = 0; i < 4; i++) {
        k.events.length = 0;
        const big = [...k.piecesOf(f.id)].sort((a, b) => b.radius - a.radius)[0]!;
        at(k, big.p[0], big.p[1]);
        run(k, 1);
        for (const s of swings(k)) expect(s.hits.length, f.id).toBe(1);
      }
    }
  });
  it('cuts right at the ends: root, tip, stem and leaves', () => {
    for (const f of cuttable.filter((c) => c.cut.axis))
      for (const end of [-1, 1]) {
        const k = make(6);
        run(k, 0.2);
        const p = k.piecesOf(f.id)[0]!,
          along = rotate(p.q, [1, 0, 0]);
        let reach = 0;
        const x = rotate([-p.q[0], -p.q[1], -p.q[2], p.q[3]], along);
        for (const s of p.solids)
          for (let i = 0; i < s.pos.length; i += 3)
            reach = Math.max(reach, end * (s.pos[i]! * x[0] + s.pos[i + 1]! * x[1] + s.pos[i + 2]! * x[2]));
        const spot: Vec3 = [p.p[0] + along[0] * end * (reach - 0.16), p.p[1] + along[1] * end * (reach - 0.16), 0.1];
        k.press({ on: 'food', piece: p, at: spot });
        const swing = swings(k)[0]!;
        expect(swing.cuts, `${f.id} ${end}`).toBe(true);
        const c = k.chop!,
          off = Math.abs(c.planes[0]!.d - (normalAt(c.yaw)[0] * spot[0] + normalAt(c.yaw)[1] * spot[1]));
        expect(off, `${f.id} ${end} cut away from the click`).toBeLessThan(0.05);
        run(k, 1.2);
        expect(k.piecesOf(f.id).length, `${f.id} ${end}`).toBeGreaterThan(1);
      }
  });
  it('cuts at the angle the hand has chosen', () => {
    const k = make(3),
      p = k.piecesOf('cheese')[0]!;
    k.press({ on: 'food', piece: p, at: p.p }, { yaw: 71 });
    expect(k.chop!.yaw).toBe(71);
  });
  it('is held high enough to pass over a tomato', () => {
    const k = make(1);
    run(k, 0.3);
    const p = k.piecesOf('tomato')[0]!,
      g = { yaw: 3, roll: 40, pitch: 5, lift: 0.3, push: 0 };
    expect(k.clearance(g, p.p[0], p.p[1] - 1.7)).toBeGreaterThan(1);
    expect(k.clearance(g, -1.2, 0.2)).toBeLessThan(1);
  });
});
describe('fast clicking', () => {
  it('always brings the page of the first food, once', () => {
    for (const f of cuttable)
      for (const gap of [0.06, 0.11, 0.19]) {
        const k = make(9),
          p = k.piecesOf(f.id)[0]!.p,
          open: string[] = [];
        run(k, 0.1);
        for (let i = 0; i < 14; i++) {
          at(k, p[0], p[1]);
          run(k, gap, () => {
            for (const e of k.events.splice(0)) if (e.type === 'open') open.push(e.section);
          });
        }
        run(k, 1.5, () => {
          for (const e of k.events.splice(0)) if (e.type === 'open') open.push(e.section);
        });
        expect(
          open.filter((s) => s === f.section),
          `${f.id} every ${gap}s`,
        ).toHaveLength(1);
      }
  });
});
describe('fish and knife', () => {
  it('is never under the blade when it lands, however fast or wherever the blade reaches it', () => {
    for (const gap of [1.6, 0.25]) {
      const k = make(5),
        r = new Random(3);
      k.forceCatch = false;
      let under = 0,
        dodges = 0;
      for (let i = 0; i < 14; i++) {
        const f = k.fish!.p,
          a = r.range(-3, 1.4),
          n = normalAt(3);
        k.press({ on: 'board', at: [f[0] + n[1] * a, f[1] - n[0] * a, 0] }, { yaw: 3 });
        const c = k.chop!;
        let seen = false;
        run(k, gap, () => {
          for (const e of k.events.splice(0)) if (e.type === 'dodge') dodges++;
          if (seen || k.time < c.at0) return;
          seen = true;
          const q = k.fish!.p,
            m = normalAt(c.yaw),
            dx = q[0] - c.at[0],
            dy = q[1] - c.at[1],
            off = dx * m[0] + dy * m[1],
            along = -dx * m[1] + dy * m[0];
          if (q[2] < 1.2 && off > BLADE_COVER[0] && off < BLADE_COVER[1] && along > EDGE[0] && along < EDGE[1]) under++;
        });
      }
      expect(under).toBe(0);
      expect(dodges).toBeGreaterThan(8);
    }
  });
  it('lifts only its head or tail when that is what is aimed at, and stays where it lies', () => {
    for (const [where, part] of [
      [-1.7, 'head'],
      [-1, 'head'],
      [1.1, 'tail'],
      [1.7, 'tail'],
      [2.6, 'tail'],
    ] as const)
      for (let s = 1; s <= 5; s++) {
        const k = make(s);
        k.forceCatch = false;
        run(k, 0.3);
        const f = k.fish!,
          a = f.p,
          c = add(f.p, rotate(f.q, [where * f.profile.place.desktop.scale, 0, 0]));
        let most = 0,
          high = 0,
          aside = 0;
        const stays = (): number => f['world'](part === 'tail' ? -1.2 : 1.7)[2],
          low = stays();
        k.press({ on: 'fish', at: [c[0], c[1], 0.5] });
        run(k, 2, () => {
          const b = f.pose.bend;
          const end = f['world'](part === 'tail' ? 2.6 : -2);
          most = Math.max(most, end[2]);
          aside = Math.max(aside, Math.abs(part === 'tail' ? b.T : b.H));
          high = Math.max(high, stays());
        });
        expect(most, `${part} at ${where} rises toward the sky`).toBeGreaterThan(1.4);
        expect(aside, `${part} at ${where} goes up, not aside`).toBeLessThan(1);
        expect(high, 'the other end never leaves the board').toBeLessThan(low + 0.35);
        expect(Math.hypot(f.p[0] - a[0], f.p[1] - a[1]), `${part} at ${where}: way moved`).toBeLessThan(1);
        expect(f.state).toBe('calm');
      }
  });
  it('folds and leaps to a nearby place when the middle is aimed at, or when the knife keeps coming', () => {
    const ways: number[] = [];
    for (let s = 1; s <= 12; s++) {
      const k = make(s);
      k.forceCatch = false;
      run(k, 0.3);
      const f = k.fish!,
        a = f.p;
      let high = 0,
        fold = 0;
      k.press({ on: 'fish', at: [a[0], a[1], 0.5] });
      run(k, 2.6, () => {
        high = Math.max(high, f.p[2]);
        fold = Math.max(fold, Math.abs(f.pose.bend.F));
      });
      expect(high).toBeGreaterThan(1);
      expect(fold).toBeGreaterThan(1);
      ways.push(Math.hypot(f.p[0] - a[0], f.p[1] - a[1]));
    }
    ways.sort((a, b) => a - b);
    expect(ways[6]).toBeLessThan(4);
    expect(ways[11]).toBeLessThan(5.4);
    const k = make(3);
    k.forceCatch = false;
    run(k, 0.3);
    const f = k.fish!;
    let high = 0;
    for (let i = 0; i < 8; i++) {
      const c = add(f.p, rotate(f.q, [1.7, 0, 0]));
      k.press({ on: 'fish', at: [c[0], c[1], 0.5] });
      run(k, 0.17, () => {
        high = Math.max(high, f.p[2]);
      });
    }
    expect(high).toBeGreaterThan(1);
  });
  it('never makes the knife wait for it', () => {
    const k = make(4);
    k.forceCatch = false;
    run(k, 0.3);
    const p = k.fish!.p;
    k.press({ on: 'fish', at: p });
    const fish = k.chop!.at0 - k.chop!.start,
      j = make(4);
    run(j, 0.3);
    j.press({ on: 'board', at: [-1.05, 0.25, 0] });
    expect(fish).toBeCloseTo(j.chop!.at0 - j.chop!.start, 5);
  });
  it('minds the blade and not the handle', () => {
    const k = make(4);
    k.forceCatch = false;
    run(k, 0.3);
    const p = k.fish!.p;
    k.press({ on: 'board', at: [p[0], p[1] + 2.7, 0] }, { yaw: 3 });
    run(k, 0.5);
    expect(k.events.some((e) => e.type === 'dodge')).toBe(false);
  });
  it('lies still when nothing happens: no swimming', () => {
    const k = make(2);
    run(k, 1);
    const a = k.fish!.p;
    let sway = 0;
    run(k, 5, () => {
      const q = k.fish!.p;
      sway = Math.max(sway, Math.hypot(q[0] - a[0], q[1] - a[1]));
    });
    expect(sway).toBeLessThan(0.06);
  });
});
describe('cut pieces', () => {
  it('come to rest, on the board and not in it', () => {
    for (const f of cuttable) {
      const k = make(3),
        p = k.piecesOf(f.id)[0]!.p;
      run(k, 0.2);
      at(k, p[0], p[1]);
      run(k, 3);
      const before = new Map(k.piecesOf(f.id).map((q) => [q.id, q.p]));
      run(k, 1.5);
      for (const q of k.piecesOf(f.id)) {
        const b = before.get(q.id)!;
        expect(Math.hypot(q.p[0] - b[0], q.p[1] - b[1]), `${f.id} still creeping`).toBeLessThan(0.05);
      }
      expect(lowest(k), `${f.id} sunk into the board`).toBeGreaterThan(-0.11);
    }
  });
  it('do not shiver in a crowded pile', () => {
    for (const seed of [3, 5]) {
      const k = make(seed),
        r = new Random(seed * 7),
        p = k.piecesOf('eggplant')[0]!.p;
      run(k, 0.2);
      for (let i = 0; i < 14; i++) {
        at(k, p[0] + r.range(-1.5, 1.5), p[1] + r.range(-0.3, 0.3));
        run(k, 0.22);
      }
      run(k, 2.6);
      const was = new Map([...k.pieces.values()].map((q) => [q.id, q.p])),
        way = new Map<number, number>();
      run(k, 1.5, () => {
        for (const q of k.pieces.values()) {
          const b = was.get(q.id)!;
          way.set(q.id, (way.get(q.id) ?? 0) + Math.hypot(q.p[0] - b[0], q.p[1] - b[1], q.p[2] - b[2]));
          was.set(q.id, q.p);
        }
      });
      expect([...way.values()].filter((v) => v > 0.12).length, `seed ${seed}`).toBeLessThan(3);
      expect(lowest(k)).toBeGreaterThan(-0.12);
    }
  });
});
describe('the angle of the knife', () => {
  it.each(cuttable.map((f) => f.id))('stays the same however often %s is clicked', (id) => {
    const k = make(3),
      r = new Random(8);
    k.forceCatch = false;
    run(k, 0.3);
    const at = k.piecesOf(id)[0]!.p,
      seen = new Set<number>();
    for (let i = 0; i < 50; i++) {
      const list = k.piecesOf(id),
        p = list[r.int(list.length)]!;
      if (i % 2) k.press({ on: 'food', piece: p, at: p.p });
      else k.press(k.pick([at[0], at[1], 30], [0, 0, -1]));
      if (k.chop!.main?.id === id || k.chop!.hit.on === 'board') seen.add(Math.round(k.chop!.yaw));
      run(k, 0.4);
    }
    expect([...seen]).toHaveLength(1);
  });
});
