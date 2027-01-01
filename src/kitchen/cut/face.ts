import { cross, dot, unit, type Plane, type Vec3 } from '../math';
import type { Solid } from './solid';

/**
 * How a food is built around its core, measured once from the uncut shape: the direction of the core, where it starts and how long it is,
 * and at points along it the middle and half-size of the food there. A cut face looks up where it lies in this, so it shows what is really there.
 */
export interface Girth {
  axis: [Vec3, Vec3, Vec3];
  x0: number;
  long: number;
  rows: [number, number, number, number][];
}
export const STATIONS = 32;

const known = new WeakMap<Float32Array, Girth>();
export function girthOf(s: Solid, core: Vec3 = [1, 0, 0]): Girth {
  const had = known.get(s.pos);
  if (had) return had;
  const a = unit(core),
    b: Vec3 = [0, 1, 0],
    c = cross(a, b),
    n = STATIONS - 1;
  let lo = Infinity,
    hi = -Infinity;
  const at = (i: number, d: Vec3): number => s.pos[i]! * d[0] + s.pos[i + 1]! * d[1] + s.pos[i + 2]! * d[2];
  for (let i = 0; i < s.pos.length; i += 3) {
    const x = at(i, a);
    lo = Math.min(lo, x);
    hi = Math.max(hi, x);
  }
  const dx = (hi - lo) / n || 1,
    box = Array.from({ length: n + 1 }, () => [Infinity, -Infinity, Infinity, -Infinity]);
  for (let i = 0; i < s.pos.length; i += 3) {
    const r = box[Math.round((at(i, a) - lo) / dx)]!,
      y = at(i, b),
      z = at(i, c);
    r[0] = Math.min(r[0]!, y);
    r[1] = Math.max(r[1]!, y);
    r[2] = Math.min(r[2]!, z);
    r[3] = Math.max(r[3]!, z);
  }
  const got = box.map((r): [number, number, number, number] | null =>
    r[0]! < Infinity ? [(r[0]! + r[1]!) / 2, (r[2]! + r[3]!) / 2, (r[1]! - r[0]!) / 2, (r[3]! - r[2]!) / 2] : null,
  );
  // stations without any points of their own lie between their neighbours
  const rows = got.map((r, i): [number, number, number, number] => {
    if (r) return r;
    let p = i,
      q = i;
    while (p > 0 && !got[p]) p--;
    while (q < n && !got[q]) q++;
    const u = got[p] ?? got[q]!,
      v = got[q] ?? u,
      t = q > p ? (i - p) / (q - p) : 0;
    return u.map((e, k) => e + (v[k]! - e) * t) as [number, number, number, number];
  });
  const g: Girth = { axis: [a, b, c], x0: lo, long: hi - lo || 1, rows };
  known.set(s.pos, g);
  return g;
}

/**
 * What a cut face carries in place of a picture position. `plane` and all points are in the food's own unscaled space.
 * flat: plain flesh, laid on straight.   grain: a number that sets this slice apart from others, and whether it runs along the core rather than across it.
 */
export function faceMap(kind: 'grain' | 'flat', plane: Plane, core: Vec3, turn: number): (p: Vec3) => [number, number] {
  if (kind === 'grain') {
    const uv: [number, number] = [turn, Math.abs(dot(plane.n, unit(core))) > 0.8 ? 0 : 1];
    return () => uv;
  }
  const e1 = unit(Math.abs(plane.n[2]) < 0.9 ? cross([0, 0, 1], plane.n) : [1, 0, 0]),
    e2 = cross(plane.n, e1);
  return (p) => [0.5 + 0.4 * dot(p, e1), 0.5 + 0.4 * dot(p, e2)];
}
