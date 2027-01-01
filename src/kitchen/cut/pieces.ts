import { CUT } from '../config';
import { EDGE } from '../knife/shape';
import type { IngredientProfile } from '../ingredients/types';
import { add, axisAngle, conj, dot, mul, rotate, unit, type Plane, type Quat, type Vec3 } from '../math';
import type { Disc } from '../physics/world';
import type { Random } from '../random';
import { faceMap, type Girth } from './face';
import { slice } from './slice';
import { massOf, spanOf, translate, type Solid } from './solid';

/** One loose object on the board: a whole ingredient or any part of it. Shapes are stored around the centre of mass. */
export interface Piece {
  id: number;
  food: IngredientProfile;
  scale: number;
  /** centre of mass in the ingredient's own scaled space */
  origin: Vec3;
  solids: Solid[];
  /** which original part each solid came from, and that part's cross-sections */
  part: number[];
  girths: Girth[];
  hull: Float32Array;
  body: number;
  radius: number;
  height: number;
  /** still long enough to get the full run of strokes */
  whole: boolean;
  /** scale of the whole ingredient's length */
  length: number;
  born: number;
  /** when it was brushed off the board, to make room */
  gone?: number;
  p: Vec3;
  q: Quat;
  p0: Vec3;
  q0: Quat;
}
/** A new piece before it is given a body. */
export interface Part {
  solids: Solid[];
  part: number[];
  origin: Vec3;
  hull: Float32Array;
  /** set for round slices */ disc?: Disc | null;
  radius: number;
  volume: number;
  thickness: number;
}

const DIRS: Vec3[] = Array.from({ length: 64 }, (_, i) => {
  const z = 1 - (2 * i + 1) / 64,
    r = Math.sqrt(1 - z * z),
    a = i * 2.399963;
  return [r * Math.cos(a), r * Math.sin(a), z];
});

/** A handful of outermost points: enough for a rolling shape, light enough for physics. Directions are spread to suit the shape, so a long eggplant gets as many points along its flanks as at its ends. */
export function hullOf(solids: Solid[]): Float32Array {
  const lo: Vec3 = [Infinity, Infinity, Infinity],
    hi: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const s of solids)
    for (let i = 0; i < s.pos.length; i++) {
      const v = s.pos[i]!,
        k = i % 3;
      if (v < lo[k]!) lo[k] = v;
      if (v > hi[k]!) hi[k] = v;
    }
  const size = hi.map((v, k) => Math.max(0.02, v - lo[k]!)),
    spread = DIRS.map((d) => [d[0] / size[0]!, d[1] / size[1]!, d[2] / size[2]!] as Vec3),
    best = DIRS.map(() => -Infinity),
    at: Vec3[] = DIRS.map(() => [0, 0, 0]);
  for (const s of solids)
    for (let i = 0; i < s.pos.length; i += 3) {
      const x = s.pos[i]!,
        y = s.pos[i + 1]!,
        z = s.pos[i + 2]!;
      for (let k = 0; k < spread.length; k++) {
        const d = spread[k]!,
          v = x * d[0] + y * d[1] + z * d[2];
        if (v > best[k]!) {
          best[k] = v;
          at[k] = [x, y, z];
        }
      }
    }
  const seen = new Set<string>(),
    out: number[] = [];
  for (const p of at) {
    const key = p.map((v) => v.toFixed(3)).join();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(...p);
    }
  }
  return new Float32Array(out);
}

/** A slice is a flat prism: the same corners on both faces, exactly level. Scattered corners make two slices that lie face to face slide into each other. Null if the piece is not flat on both sides, or bulges out between them. */
function slabOf(solids: Solid[], n: Vec3, lo: number, hi: number): { hull: Float32Array; disc: Disc | null } | null {
  const u = unit(Math.abs(n[2]) < 0.8 ? [-n[1], n[0], 0] : [0, n[2], -n[1]]),
    v: Vec3 = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]],
    near = Math.min(0.012, (hi - lo) * 0.1),
    K = 14,
    out: number[] = [];
  const reach = [new Float32Array(K).fill(-Infinity), new Float32Array(K).fill(-Infinity)],
    at = [new Float32Array(K * 2), new Float32Array(K * 2)],
    all = new Float32Array(K).fill(-Infinity);
  for (const { pos } of solids)
    for (let i = 0; i < pos.length; i += 3) {
      const h = pos[i]! * n[0] + pos[i + 1]! * n[1] + pos[i + 2]! * n[2],
        side = h < lo + near ? 0 : h > hi - near ? 1 : -1;
      const a = pos[i]! * u[0] + pos[i + 1]! * u[1] + pos[i + 2]! * u[2],
        b = pos[i]! * v[0] + pos[i + 1]! * v[1] + pos[i + 2]! * v[2];
      for (let k = 0; k < K; k++) {
        const r = a * Math.cos((k * TURN) / K) + b * Math.sin((k * TURN) / K);
        if (r > all[k]!) all[k] = r;
        if (side >= 0 && r > reach[side]![k]!) {
          reach[side]![k] = r;
          at[side]![k * 2] = a;
          at[side]![k * 2 + 1] = b;
        }
      }
    }
  const wide = (s: number): number => {
    let m = 0;
    for (let k = 0; k < K / 2; k++) m = Math.max(m, reach[s]![k]! + reach[s]![k + K / 2]!);
    return m;
  };
  if (!(Math.min(wide(0), wide(1)) > 0.6 * Math.max(wide(0), wide(1)))) return null;
  for (let k = 0; k < K; k++) if (all[k]! > Math.max(reach[0]![k]!, reach[1]![k]!) + 0.03) return null;
  for (const s of [0, 1])
    for (let k = 0; k < K; k++) {
      const a = at[s]![k * 2]!,
        b = at[s]![k * 2 + 1]!,
        h = s ? hi : lo;
      out.push(n[0] * h + u[0] * a + v[0] * b, n[1] * h + u[1] * a + v[1] * b, n[2] * h + u[2] * a + v[2] * b);
    }
  // nearly round slices are given to the physics as discs
  const c = [0, 1, 2].map((k) => {
    let m = 0;
    for (let i = k; i < out.length; i += 3) m += out[i]!;
    return (m * 3) / out.length;
  }) as unknown as Vec3;
  let mean = 0,
    least = Infinity,
    most = 0;
  for (let i = 0; i < out.length; i += 3) {
    const d: Vec3 = [out[i]! - c[0], out[i + 1]! - c[1], out[i + 2]! - c[2]],
      h = dot(d, n),
      r = Math.sqrt(Math.max(0, dot(d, d) - h * h));
    mean += (r * 3) / out.length;
    least = Math.min(least, r);
    most = Math.max(most, r);
  }
  return {
    hull: new Float32Array(out),
    disc: least > 0.86 * most ? { middle: c, axis: n, half: (hi - lo) / 2, radius: mean } : null,
  };
}
const TURN = Math.PI * 2;

/** Moves solids so their shared centre of mass is the origin. */
export function settle(solids: Solid[], part: number[], base: Vec3, n?: Vec3): Part | null {
  let volume = 0,
    c: Vec3 = [0, 0, 0];
  for (const s of solids) {
    const m = massOf(s),
      v = Math.max(0, m.volume);
    volume += v;
    c = add(c, mul(m.centre, v));
  }
  if (volume < 1e-6) return null;
  c = mul(c, 1 / volume);
  const moved = solids.map((s) => translate(s, mul(c, -1))),
    [a, b] = n ? spanOf(moved, n) : [0, 1];
  let hull = hullOf(moved),
    radius = 0;
  for (let i = 0; i < hull.length; i += 3) radius = Math.max(radius, Math.hypot(hull[i]!, hull[i + 1]!, hull[i + 2]!));
  const slab = n && b - a < radius ? slabOf(moved, n, a, b) : null;
  if (slab) hull = slab.hull;
  return {
    solids: moved,
    part,
    origin: add(base, c),
    hull,
    disc: slab?.disc ?? null,
    radius,
    volume,
    thickness: b - a,
  };
}

export const toLocal = (p: Piece, world: Plane): Plane => {
  const n = rotate(conj(p.q), world.n);
  return { n, d: world.d - dot(world.n, p.p) };
};

export interface Cut {
  below: Part[];
  above: Part[];
}

/** Thin offcuts shift a little while the blade comes down; this close still counts as under it. */
const NEAR = 0.1;
/** Works out both sides of a cut. Returns null if the plane misses the food. If nothing clean came out where the blade is, it is cut a hair to the side, or straight through the middle of its largest part: a cut that lands always divides. */
export function cutPiece(piece: Piece, world: Plane, rng: Random): Cut | null {
  const { n, d } = toLocal(piece, world),
    [lo, hi] = spanOf(piece.solids, n);
  if (d <= lo - NEAR || d >= hi + NEAR) return null;
  const first = divide(piece, { n, d }, rng);
  if (first) return first;
  const main = piece.solids.map(massOf).sort((a, b) => b.volume - a.volume)[0]!,
    mid = dot(main.centre, n);
  for (const [to, turn] of [
    [mid, 0],
    [mid, 0.05],
    [mid, -0.05],
    [mid, 0.4],
    [mid, -0.4],
  ] as const) {
    const m = turn ? rotate(axisAngle(rotate(conj(piece.q), [0, 0, 1]), turn), n) : n,
      r = divide(piece, { n: m, d: turn ? dot(main.centre, m) : to }, rng);
    if (r) return r;
  }
  return null;
}
function divide(piece: Piece, { n, d }: Plane, rng: Random): Cut | null {
  const { food, scale, origin } = piece,
    inFood = (p: Vec3): Vec3 => mul(add(p, origin), 1 / scale);
  const plane: Plane = { n, d: (d + dot(n, origin)) / scale },
    map = faceMap(food.inside.map, plane, food.inside.core, rng.next());
  const side = {
    below: { solids: [] as Solid[], part: [] as number[] },
    above: { solids: [] as Solid[], part: [] as number[] },
  };
  let cut = false;
  for (let i = 0; i < piece.solids.length; i++) {
    const s = piece.solids[i]!,
      [a, b] = spanOf([s], n);
    if (b <= d) {
      side.below.solids.push(s);
      side.below.part.push(piece.part[i]!);
      continue;
    }
    if (a >= d) {
      side.above.solids.push(s);
      side.above.part.push(piece.part[i]!);
      continue;
    }
    const h = slice(s, { n, d }, (p) => map(inFood(p)));
    if (!h) {
      const m = massOf(s).centre,
        to = dot(m, n) < d ? side.below : side.above;
      to.solids.push(s);
      to.part.push(piece.part[i]!);
      continue;
    }
    if (h.below) {
      side.below.solids.push(h.below);
      side.below.part.push(piece.part[i]!);
    }
    if (h.above) {
      side.above.solids.push(h.above);
      side.above.part.push(piece.part[i]!);
    }
    cut = true;
  }
  if (!cut && !(side.below.solids.length && side.above.solids.length)) return null;
  const parts = (g: { solids: Solid[]; part: number[] }): Part[] =>
    loosen(piece, g)
      .map((k) => settle(k.solids, k.part, origin, n))
      .filter((k): k is Part => !!k);
  const below = parts(side.below),
    above = parts(side.above);
  return below.length && above.length ? { below, above } : null;
}

const THREAD = 0.0015;
/** Leaves cut away from the stalk that held them fall apart. */
function loosen(piece: Piece, g: { solids: Solid[]; part: number[] }): { solids: Solid[]; part: number[] }[] {
  const j = piece.food.cut.joint;
  if (g.solids.length < 2) return g.solids.length ? [g] : [];
  // stems and leaves with nothing left to hold them are separate things
  if (!g.part.includes(0)) {
    // fine threads such as roots stay together as one tuft
    const out: { solids: Solid[]; part: number[] }[] = [],
      tuft = { solids: [] as Solid[], part: [] as number[] };
    g.solids.forEach((s, i) => {
      if (massOf(s).volume < THREAD * piece.scale ** 3) {
        tuft.solids.push(s);
        tuft.part.push(g.part[i]!);
      } else out.push({ solids: [s], part: [g.part[i]!] });
    });
    return tuft.solids.length ? [...out, tuft] : out;
  }
  if (j === null) return [g];
  const x = (s: Solid): [number, number] => {
    const [a, b] = spanOf([s], [1, 0, 0]);
    return [(a + piece.origin[0]) / piece.scale, (b + piece.origin[0]) / piece.scale];
  };
  const hub = g.part.indexOf(0),
    joined = hub >= 0 && x(g.solids[hub]!)[1] > j,
    main = { solids: [] as Solid[], part: [] as number[] },
    loose: { solids: Solid[]; part: number[] }[] = [];
  g.solids.forEach((s, i) => {
    if (hub >= 0 && (i === hub || joined || x(s)[0] < j - 0.1)) {
      main.solids.push(s);
      main.part.push(g.part[i]!);
    } else loose.push({ solids: [s], part: [g.part[i]!] });
  });
  return main.solids.length ? [main, ...loose] : loose;
}

/** Blade angle, kept in a range a right hand could hold: tip up or to the left, never handle-first. */
export const yawOf = (n: Vec3): number => {
  let a = (Math.atan2(n[1], n[0]) * 180) / Math.PI;
  while (a <= -62) a += 180;
  while (a > 118) a -= 180;
  return a;
};
export const normalAt = (yaw: number): Vec3 => [Math.cos((yaw * Math.PI) / 180), Math.sin((yaw * Math.PI) / 180), 0];

/** Which way to cut a piece: across its length while whole, across its longest side after that. Repeated cuts therefore dice it. */
export function bestYaw(piece: Piece, usual = 3): number {
  const { axis } = piece.food.cut;
  if (piece.whole && axis) {
    const w = rotate(piece.q, axis);
    if (Math.hypot(w[0], w[1]) > 0.5) return yawOf(unit([w[0], w[1], 0]));
  }
  const h = piece.hull;
  if (piece.whole && !axis) return usual;
  let mx = 0,
    my = 0,
    xx = 0,
    xy = 0,
    yy = 0;
  const pts: Vec3[] = [],
    k = h.length / 3;
  for (let i = 0; i < h.length; i += 3) {
    const p = rotate(piece.q, [h[i]!, h[i + 1]!, h[i + 2]!]);
    pts.push(p);
    mx += p[0] / k;
    my += p[1] / k;
  }
  for (const p of pts) {
    xx += (p[0] - mx) ** 2;
    xy += (p[0] - mx) * (p[1] - my);
    yy += (p[1] - my) ** 2;
  }
  const t = 0.5 * Math.atan2(2 * xy, xx - yy),
    mid = (xx + yy) / 2,
    r = Math.hypot((xx - yy) / 2, xy);
  if ((mid + r) / Math.max(1e-9, mid - r) < 1.35) return usual;
  return yawOf([Math.cos(t), Math.sin(t), 0]);
}

/** The cut through a point, exactly where it is asked for, stems, roots and leaves included. Only within a hair of an end is it moved inward. Null if the piece is as small as it gets, across its length as well. */
export function planeThrough(piece: Piece, n: Vec3, at: Vec3): Plane | null {
  const [lo, hi] = reachAcross(piece, n),
    d = dot(n, at),
    m = Math.min(CUT.margin, (hi - lo) * 0.3);
  const small = (m: Vec3): boolean => {
    const [a, b] = reachAcross(piece, m);
    return b - a < CUT.smallest;
  };
  return small(n) && small(normalAt(bestYaw(piece))) ? null : { n, d: Math.min(hi - m, Math.max(lo + m, d)) };
}
/** From where to where a piece reaches in one direction. */
export function reachAcross(piece: Piece, n: Vec3): [number, number] {
  const base = dot(n, piece.p),
    [a, b] = spanOf(piece.solids, rotate(conj(piece.q), n));
  return [base + a, base + b];
}

/** How much of the edge, laid through `at`, goes into this piece, and how long the piece is there. */
export function underEdge(
  piece: Piece,
  { n, d }: Plane,
  at: Vec3,
): { under: number; long: number; lo: number; hi: number } | null {
  const along: Vec3 = [-n[1], n[0], 0],
    mid = dot(along, at);
  if (
    Math.abs(dot(n, piece.p) - d) > piece.radius * 1.6 + 0.6 ||
    Math.abs(dot(along, piece.p) - mid) > piece.radius * 1.6 + 2.4
  )
    return null;
  const [lo, hi] = reachAcross(piece, n);
  if (d < lo || d > hi) return null;
  const ln = rotate(conj(piece.q), n),
    la = rotate(conj(piece.q), along),
    off = d - dot(n, piece.p),
    base = dot(along, piece.p) - mid;
  let a = Infinity,
    b = -Infinity;
  // where the piece's sides pass through the line of the cut
  for (const { pos, tri } of piece.solids)
    for (let t = 0; t < tri.length; t += 3)
      for (let k = 0; k < 3; k++) {
        const v = tri[t + k]! * 3,
          w = tri[t + ((k + 1) % 3)]! * 3,
          e = pos[v]! * ln[0] + pos[v + 1]! * ln[1] + pos[v + 2]! * ln[2] - off,
          f = pos[w]! * ln[0] + pos[w + 1]! * ln[1] + pos[w + 2]! * ln[2] - off;
        if (e > 0 === f > 0) continue;
        const u = e / (e - f),
          m =
            base +
            (pos[v]! + (pos[w]! - pos[v]!) * u) * la[0] +
            (pos[v + 1]! + (pos[w + 1]! - pos[v + 1]!) * u) * la[1] +
            (pos[v + 2]! + (pos[w + 2]! - pos[v + 2]!) * u) * la[2];
        if (m < a) a = m;
        if (m > b) b = m;
      }
  const under = Math.min(b, EDGE[1]) - Math.max(a, EDGE[0]);
  return under > 0 ? { under, long: b - a, lo, hi } : null;
}
/** Does the edge really go into this piece, rather than just brush an end of it? Food that was not aimed at has to lie well under the blade (`firm`). Returns how much of its width there is under the edge, or 0. */
export function crossed(piece: Piece, plane: Plane, at: Vec3, firm = false): number {
  const e = underEdge(piece, plane, at);
  return !!e &&
    e.hi - e.lo >= CUT.smallest &&
    plane.d > e.lo + CUT.margin &&
    plane.d < e.hi - CUT.margin &&
    e.under > (firm ? Math.min(0.8, e.long * 0.6) : Math.min(0.3, e.long * 0.35))
    ? Math.min(1, e.under / e.long)
    : 0;
}
