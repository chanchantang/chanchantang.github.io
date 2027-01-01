import { cross, dot, sub, type Vec3 } from '../math';

/** A closed shape. Triangles share positions, so gaps are impossible; normals, texture positions and colours belong to each corner. */
export interface Solid {
  /** xyz per position */
  pos: Float32Array;
  /** three position numbers per triangle */
  tri: Uint32Array;
  /** xyz per corner */
  nor: Float32Array;
  /** uv per corner */
  uv: Float32Array;
  /** rgb per corner, linear */
  col: Float32Array | null;
  /** index into `mats`, per triangle */
  mat: Uint8Array;
  mats: string[];
  /** material of any freshly cut face */
  inside: string;
}

export const point = (s: Solid, i: number): Vec3 => [s.pos[i * 3]!, s.pos[i * 3 + 1]!, s.pos[i * 3 + 2]!];

/** Volume and centre of mass, by summing signed tetrahedra. */
export function massOf(s: Solid): { volume: number; centre: Vec3 } {
  let v = 0,
    x = 0,
    y = 0,
    z = 0;
  const { pos, tri } = s;
  for (let i = 0; i < tri.length; i += 3) {
    const a = tri[i]! * 3,
      b = tri[i + 1]! * 3,
      c = tri[i + 2]! * 3;
    const ax = pos[a]!,
      ay = pos[a + 1]!,
      az = pos[a + 2]!,
      bx = pos[b]!,
      by = pos[b + 1]!,
      bz = pos[b + 2]!,
      cx = pos[c]!,
      cy = pos[c + 1]!,
      cz = pos[c + 2]!;
    const t = (ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx)) / 6;
    v += t;
    x += (t * (ax + bx + cx)) / 4;
    y += (t * (ay + by + cy)) / 4;
    z += (t * (az + bz + cz)) / 4;
  }
  return Math.abs(v) < 1e-9 ? { volume: 0, centre: [0, 0, 0] } : { volume: v, centre: [x / v, y / v, z / v] };
}

/** Number of edges without exactly one matching neighbour. Zero means the shape is closed. */
export function openEdges(s: Solid): number {
  const n = s.pos.length / 3,
    m = new Map<number, number>();
  for (let i = 0; i < s.tri.length; i += 3)
    for (let k = 0; k < 3; k++) {
      const a = s.tri[i + k]!,
        b = s.tri[i + ((k + 1) % 3)]!,
        key = Math.min(a, b) * n + Math.max(a, b);
      m.set(key, (m.get(key) ?? 0) + (a < b ? 1 : -1));
    }
  let bad = 0;
  for (const v of m.values()) if (v !== 0) bad++;
  return bad;
}

export interface Box {
  lo: Vec3;
  hi: Vec3;
}
export function boxOf(solids: Solid[]): Box {
  const lo: Vec3 = [Infinity, Infinity, Infinity],
    hi: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const s of solids)
    for (let i = 0; i < s.pos.length; i++) {
      const k = i % 3,
        v = s.pos[i]!;
      if (v < lo[k]!) lo[k] = v;
      if (v > hi[k]!) hi[k] = v;
    }
  return { lo, hi };
}

/** Extent of the solids along a direction. */
export function spanOf(solids: Solid[], n: Vec3): [number, number] {
  let a = Infinity,
    b = -Infinity;
  for (const s of solids)
    for (let i = 0; i < s.pos.length; i += 3) {
      const d = s.pos[i]! * n[0] + s.pos[i + 1]! * n[1] + s.pos[i + 2]! * n[2];
      if (d < a) a = d;
      if (d > b) b = d;
    }
  return [a, b];
}

export function translate(s: Solid, by: Vec3): Solid {
  const pos = s.pos.slice();
  for (let i = 0; i < pos.length; i += 3) {
    pos[i] = pos[i]! + by[0];
    pos[i + 1] = pos[i + 1]! + by[1];
    pos[i + 2] = pos[i + 2]! + by[2];
  }
  return { ...s, pos };
}

const boxes = new WeakMap<Solid, Float64Array>();
/** Whether a ray goes through the box around a solid: a quick no before every triangle is tried. Only for solids that keep their shape. */
export function mayHit(s: Solid, o: Vec3, d: Vec3): boolean {
  let b = boxes.get(s);
  if (!b) {
    b = new Float64Array([Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]);
    for (let i = 0; i < s.pos.length; i++) {
      const v = s.pos[i]!,
        e = i % 3;
      if (v < b[e]!) b[e] = v;
      if (v > b[e + 3]!) b[e + 3] = v;
    }
    boxes.set(s, b);
  }
  let from = 0,
    to = Infinity;
  for (let e = 0; e < 3; e++) {
    const k = 1 / (d[e]! || 1e-12),
      x = (b[e]! - 1e-3 - o[e]!) * k,
      y = (b[e + 3]! + 1e-3 - o[e]!) * k;
    from = Math.max(from, Math.min(x, y));
    to = Math.min(to, Math.max(x, y));
  }
  return from <= to;
}
/** First hit of a ray on a solid, front faces only. Returns distance or Infinity. */
export function rayHit(s: Solid, o: Vec3, d: Vec3): number {
  let best = Infinity;
  const { pos, tri } = s;
  for (let i = 0; i < tri.length; i += 3) {
    const a = tri[i]! * 3,
      b = tri[i + 1]! * 3,
      c = tri[i + 2]! * 3;
    const e1x = pos[b]! - pos[a]!,
      e1y = pos[b + 1]! - pos[a + 1]!,
      e1z = pos[b + 2]! - pos[a + 2]!,
      e2x = pos[c]! - pos[a]!,
      e2y = pos[c + 1]! - pos[a + 1]!,
      e2z = pos[c + 2]! - pos[a + 2]!;
    const px = d[1] * e2z - d[2] * e2y,
      py = d[2] * e2x - d[0] * e2z,
      pz = d[0] * e2y - d[1] * e2x,
      det = e1x * px + e1y * py + e1z * pz;
    if (det < 1e-10) continue;
    const tx = o[0] - pos[a]!,
      ty = o[1] - pos[a + 1]!,
      tz = o[2] - pos[a + 2]!,
      u = tx * px + ty * py + tz * pz;
    if (u < 0 || u > det) continue;
    const qx = ty * e1z - tz * e1y,
      qy = tz * e1x - tx * e1z,
      qz = tx * e1y - ty * e1x,
      v = d[0] * qx + d[1] * qy + d[2] * qz;
    if (v < 0 || u + v > det) continue;
    const t = (e2x * qx + e2y * qy + e2z * qz) / det;
    if (t > 0 && t < best) best = t;
  }
  return best;
}

export const triNormal = (a: Vec3, b: Vec3, c: Vec3): Vec3 => cross(sub(b, a), sub(c, a));
export { dot };
