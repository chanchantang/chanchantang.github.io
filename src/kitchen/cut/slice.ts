import { ShapeUtils, Vector2 } from 'three';
import { add, cross, mul, unit, type Plane, type Vec3 } from '../math';
import { massOf, openEdges, type Solid } from './solid';

/** Gives the texture position of a point on a cut face. */
export type FaceMap = (p: Vec3) => [number, number];
export interface Halves {
  below: Solid | null;
  above: Solid | null;
}

const EPS = 1e-6;

class Builder {
  tri: number[] = [];
  nor: number[] = [];
  uv: number[] = [];
  col: number[] = [];
  mat: number[] = [];
  private map = new Map<number, number>();
  pos: number[] = [];
  constructor(private src: number[]) {}
  private id(i: number): number {
    let k = this.map.get(i);
    if (k === undefined) {
      k = this.pos.length / 3;
      this.map.set(i, k);
      this.pos.push(this.src[i * 3]!, this.src[i * 3 + 1]!, this.src[i * 3 + 2]!);
    }
    return k;
  }
  add(p: [number, number, number], c: [Corner, Corner, Corner], m: number): void {
    this.tri.push(this.id(p[0]), this.id(p[1]), this.id(p[2]));
    this.mat.push(m);
    for (const q of c) {
      this.nor.push(q[0], q[1], q[2]);
      this.uv.push(q[3], q[4]);
      this.col.push(q[5], q[6], q[7]);
    }
  }
  done(s: Solid, mats: string[]): Solid {
    return {
      pos: new Float32Array(this.pos),
      tri: new Uint32Array(this.tri),
      nor: new Float32Array(this.nor),
      uv: new Float32Array(this.uv),
      col: s.col ? new Float32Array(this.col) : null,
      mat: new Uint8Array(this.mat),
      mats,
      inside: s.inside,
    };
  }
}
/** nx ny nz u v r g b */
type Corner = [number, number, number, number, number, number, number, number];

/**
 * Cuts a closed solid with a plane into two closed solids. `below` is the side where n·p < d.
 * If the plane misses, the whole solid comes back on its own side. Returns null if no clean cut was possible.
 */
export function slice(s: Solid, plane: Plane, face: FaceMap): Halves | null {
  for (const nudge of [0, 0.0031, -0.0043, 0.0089, -0.0117]) {
    const r = tryCut(s, { n: plane.n, d: plane.d + nudge }, face);
    if (r) return r;
  }
  return null;
}

function tryCut(s: Solid, { n, d }: Plane, face: FaceMap): Halves | null {
  const nv = s.pos.length / 3,
    dist = new Float64Array(nv);
  let lo = 0,
    hi = 0;
  for (let i = 0; i < nv; i++) {
    let q = s.pos[i * 3]! * n[0] + s.pos[i * 3 + 1]! * n[1] + s.pos[i * 3 + 2]! * n[2] - d;
    if (Math.abs(q) < EPS) q = EPS;
    dist[i] = q;
    if (q < 0) lo++;
    else hi++;
  }
  if (!lo) return { below: null, above: s };
  if (!hi) return { below: s, above: null };

  const src: number[] = Array.from(s.pos),
    cutId = new Map<number, number>();
  const cutPoint = (a: number, b: number): number => {
    const x = Math.min(a, b),
      y = Math.max(a, b),
      key = x * nv + y;
    let id = cutId.get(key);
    if (id === undefined) {
      const t = dist[x]! / (dist[x]! - dist[y]!);
      id = src.length / 3;
      cutId.set(key, id);
      for (let k = 0; k < 3; k++) src.push(s.pos[x * 3 + k]! + (s.pos[y * 3 + k]! - s.pos[x * 3 + k]!) * t);
    }
    return id;
  };
  const below = new Builder(src),
    above = new Builder(src);
  const corner = (c: number): Corner => [
    s.nor[c * 3]!,
    s.nor[c * 3 + 1]!,
    s.nor[c * 3 + 2]!,
    s.uv[c * 2]!,
    s.uv[c * 2 + 1]!,
    s.col ? s.col[c * 3]! : 1,
    s.col ? s.col[c * 3 + 1]! : 1,
    s.col ? s.col[c * 3 + 2]! : 1,
  ];
  const mix = (a: Corner, b: Corner, t: number): Corner => a.map((v, i) => v + (b[i]! - v) * t) as Corner;
  /** boundary edges of the face on the `above` side, start -> ends. After many cuts a piece can touch itself, and then more than one edge starts at a point. */
  const next = new Map<number, number[]>(),
    join = (a: number, b: number): void => {
      if (a === b) return;
      const back = next.get(b),
        k = back ? back.indexOf(a) : -1;
      if (k >= 0) {
        back!.splice(k, 1);
        return;
      } // there and back again encloses nothing
      const l = next.get(a);
      if (l) l.push(b);
      else next.set(a, [b]);
    };
  let tint: Vec3 = [0, 0, 0],
    tints = 0;

  for (let t = 0; t < s.tri.length; t += 3) {
    const v = [s.tri[t]!, s.tri[t + 1]!, s.tri[t + 2]!] as const,
      up = v.map((i) => dist[i]! > 0),
      count = +up[0]! + +up[1]! + +up[2]!,
      m = s.mat[t / 3]!;
    if (count === 0 || count === 3) {
      (count ? above : below).add([v[0], v[1], v[2]], [corner(t), corner(t + 1), corner(t + 2)], m);
      continue;
    }
    const k = up.findIndex((u) => u === (count === 1)),
      A = v[k]!,
      B = v[(k + 1) % 3]!,
      C = v[(k + 2) % 3]!;
    const cA = corner(t + k),
      cB = corner(t + ((k + 1) % 3)),
      cC = corner(t + ((k + 2) % 3));
    const ab = cutPoint(A, B),
      ac = cutPoint(A, C),
      cab = mix(cA, cB, dist[A]! / (dist[A]! - dist[B]!)),
      cac = mix(cA, cC, dist[A]! / (dist[A]! - dist[C]!));
    const one = count === 1 ? above : below,
      two = count === 1 ? below : above;
    one.add([A, ab, ac], [cA, cab, cac], m);
    two.add([ab, B, C], [cab, cB, cC], m);
    two.add([ab, C, ac], [cab, cC, cac], m);
    if (count === 1) join(ac, ab);
    else join(ab, ac);
    tint = [tint[0] + cab[5], tint[1] + cab[6], tint[2] + cab[7]];
    tints++;
  }

  // Join the crossing points into closed loops.
  const loops: number[][] = [],
    edges = new Set<string>();
  for (const [a, l] of next) for (const b of l) edges.add(`${a}_${b}`);
  for (const start of [...next.keys()])
    while (next.get(start)?.length) {
      const path: number[] = [start];
      let at = start;
      do {
        const to = next.get(at)?.pop();
        if (to === undefined) return null;
        at = to;
        const k = path.indexOf(at);
        if (k < 0) {
          path.push(at);
          continue;
        } // back at a point it has been through: that part is a loop of its own
        const loop = path.splice(k);
        if (loop.length < 3) return null;
        loops.push(loop);
        path.push(at);
      } while (at !== start || path.length > 1);
    }

  // Flatten the loops, seen from the `above` side's open end (looking along +n).
  const out: Vec3 = [-n[0], -n[1], -n[2]],
    e1 = unit(Math.abs(n[2]) < 0.9 ? cross([0, 0, 1], out) : cross([1, 0, 0], out)),
    e2 = cross(out, e1);
  const at3 = (i: number): Vec3 => [src[i * 3]!, src[i * 3 + 1]!, src[i * 3 + 2]!];
  const flat = (i: number): Vector2 => {
    const p = at3(i);
    return new Vector2(p[0] * e1[0] + p[1] * e1[1] + p[2] * e1[2], p[0] * e2[0] + p[1] * e2[1] + p[2] * e2[2]);
  };
  const L = loops
    .map((ids) => {
      const pts = ids.map(flat);
      return { ids, pts, area: ShapeUtils.area(pts) };
    })
    .filter((l) => Math.abs(l.area) > 1e-10 || l.ids.length > 2);
  const outer = L.filter((l) => l.area > 0),
    holes = L.filter((l) => l.area <= 0);
  const owner = new Map<(typeof L)[number], typeof L>();
  for (const o of outer) owner.set(o, []);
  for (const h of holes) {
    const inside = outer.filter((o) => contains(o.pts, h.pts[0]!)).sort((a, b) => a.area - b.area)[0];
    if (inside) owner.get(inside)!.push(h);
    else owner.set(h, []); // a paper-thin bit that is folded over: it is closed the way its outline runs
  }

  const mats = s.mats.includes(s.inside) ? s.mats : [...s.mats, s.inside],
    im = mats.indexOf(s.inside);
  const shade: Vec3 = tints
    ? [lighten(tint[0] / tints), lighten(tint[1] / tints), lighten(tint[2] / tints)]
    : [1, 1, 1];
  for (const [o, hs] of owner) {
    const ids = [...o.ids, ...hs.flatMap((h) => h.ids)],
      tris = ShapeUtils.triangulateShape(
        o.pts.slice(),
        hs.map((h) => h.pts.slice()),
      ).map((t) => [ids[t[0]!]!, ids[t[1]!]!, ids[t[2]!]!] as [number, number, number]);
    const where = new Map<number, Vector2>();
    [o, ...hs].forEach((l) => l.ids.forEach((id, i) => where.set(id, l.pts[i]!)));
    // One direction for the whole face: judging tiny slivers one by one would flip some by rounding.
    let turn = 0;
    for (const t of tris) {
      const [a, b, c] = t.map((i) => where.get(i)!) as [Vector2, Vector2, Vector2];
      turn += (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    }
    if (turn * (o.area < 0 ? -1 : 1) < 0) for (const t of tris) [t[1], t[2]] = [t[2], t[1]];
    for (const t of mend(tris, edges, [o.ids, ...hs.map((h) => h.ids)])) {
      const c = t.map((i): Corner => {
        const [u, v] = face(at3(i));
        return [out[0], out[1], out[2], u, v, shade[0], shade[1], shade[2]];
      }) as [Corner, Corner, Corner];
      above.add(t, c, im);
      const flip = (q: Corner): Corner => [n[0], n[1], n[2], q[3], q[4], q[5], q[6], q[7]];
      below.add([t[0], t[2], t[1]], [flip(c[0]), flip(c[2]), flip(c[1])], im);
    }
  }
  const a = below.done(s, mats),
    b = above.done(s, mats);
  if (openEdges(a) || openEdges(b)) return null;
  const va = massOf(a).volume,
    vb = massOf(b).volume;
  if (va < 1e-6 || vb < 1e-6) return va < vb ? { below: null, above: s } : { below: s, above: null };
  return { below: a, above: b };
}

const lighten = (c: number): number => c + (1 - c) * 0.16;

/** Triangulation drops slivers with no area, which would leave invisible gaps for later cuts to trip on. Find those gaps and fill them. */
function mend(tris: [number, number, number][], edges: Set<string>, loops: number[][]): [number, number, number][] {
  const list = tris.filter((t) => t[0] !== t[1] && t[1] !== t[2] && t[2] !== t[0]),
    have = new Set<string>();
  for (const t of list) for (let k = 0; k < 3; k++) have.add(`${t[k]}_${t[(k + 1) % 3]}`);
  const need = new Map<number, number[]>(),
    want = (a: number, b: number): void => {
      const l = need.get(a);
      if (l) l.push(b);
      else need.set(a, [b]);
    };
  for (const t of list)
    for (let k = 0; k < 3; k++) {
      const a = t[k]!,
        b = t[(k + 1) % 3]!;
      if (!edges.has(`${a}_${b}`) && !have.has(`${b}_${a}`)) want(b, a);
    }
  for (const l of loops)
    l.forEach((a, i) => {
      const b = l[(i + 1) % l.length]!;
      if (!have.has(`${a}_${b}`)) want(a, b);
    });
  for (const first of [...need.keys()])
    while (need.get(first)?.length) {
      const loop = [first];
      let at = need.get(first)!.pop()!;
      while (at !== first) {
        loop.push(at);
        const to = need.get(at)?.pop();
        if (to === undefined) return list;
        at = to;
      }
      for (let i = 1; i + 1 < loop.length; i++) list.push([loop[0]!, loop[i]!, loop[i + 1]!]);
    }
  return list;
}

function contains(poly: Vector2[], p: Vector2): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!,
      b = poly[j]!;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** The outline a plane would cut, as separate segments. Used to draw the chalk line on the food. */
export function outline(s: Solid, { n, d }: Plane): [Vec3, Vec3][] {
  const segs: [Vec3, Vec3][] = [],
    q = [0, 0, 0];
  for (let t = 0; t < s.tri.length; t += 3) {
    const p = [0, 1, 2].map((k): Vec3 => {
      const i = s.tri[t + k]! * 3;
      return [s.pos[i]!, s.pos[i + 1]!, s.pos[i + 2]!];
    }) as [Vec3, Vec3, Vec3];
    for (let k = 0; k < 3; k++) {
      q[k] = p[k]![0] * n[0] + p[k]![1] * n[1] + p[k]![2] * n[2] - d;
    }
    const hit: Vec3[] = [];
    for (let k = 0; k < 3; k++) {
      const j = (k + 1) % 3;
      if (q[k]! > 0 !== q[j]! > 0) {
        const f = q[k]! / (q[k]! - q[j]!);
        hit.push(add(mul(p[k]!, 1 - f), mul(p[j]!, f)));
      }
    }
    if (hit.length === 2) segs.push([hit[0]!, hit[1]!]);
  }
  return segs;
}
