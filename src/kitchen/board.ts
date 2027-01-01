import { BOARD, type LayoutId } from './config';
import { RAD, clamp, smooth, type Vec3 } from './math';

/** Blows on one spot of bare board until it breaks in two, and how close together they must land. */
export const BREAK_AFTER = 25,
  SAME_SPOT = { across: 0.34, along: 0.9 };
/** A place that keeps being hit. `level` runs from 0 to 1, where the board gives way. */
export interface Wear {
  x: number;
  y: number;
  yaw: number;
  hits: number;
  level: number;
  seed: number;
}
/** A broken board: the crack goes through a point in the direction of the blade. */
export interface Crack {
  x: number;
  y: number;
  yaw: number;
  seed: number;
}
/** One half after the break: which side of the crack it is on, its middle, and how it has moved. */
export interface Half {
  side: 1 | -1;
  middle: [number, number];
  by: [number, number];
  turn: number;
  /** corners before it moved, anticlockwise */ outline: [number, number][];
}

/** How far each half moves out, and how far it turns. */
export const GAP = 0.2;
const TURN = 0.012;
/** How far the crack strays from a straight line, `t` along it from the spot that was hit. The board's shader has the same sums. */
export const stray = (t: number, seed: number): number =>
  smooth(Math.abs(t), 0.5, 1.6) *
  (0.09 * Math.sin(1.9 * t + seed) +
    0.05 * Math.sin(5.3 * t + 2.1 * seed) +
    0.03 * Math.sin(13.1 * t + 3.7 * seed) +
    0.012 * Math.sin(31 * t + seed));
export const strayGlsl =
  'float stray(float t, float s){ return smoothstep(0.5, 1.6, abs(t)) * (0.09 * sin(1.9 * t + s) + 0.05 * sin(5.3 * t + 2.1 * s) + 0.03 * sin(13.1 * t + 3.7 * s) + 0.012 * sin(31.0 * t + s)); }';

/** The board's rounded outline as a ring of points, anticlockwise. */
export function outlineOf(layout: LayoutId, r = 0.42): [number, number][] {
  const [x, y] = BOARD[layout].map((v) => v / 2 - r) as [number, number],
    out: [number, number][] = [];
  for (const [cx, cy, a] of [
    [x, -y, -90],
    [x, y, 0],
    [-x, y, 90],
    [-x, -y, 180],
  ] as const)
    for (let k = 0; k <= 10; k++)
      out.push([cx + r * Math.cos((a + k * 9) * RAD), cy + r * Math.sin((a + k * 9) * RAD)]);
  return out;
}
/** Splits the board along a crack. */
export function halvesOf(layout: LayoutId, c: Crack): [Half, Half] {
  const nx = Math.cos(c.yaw * RAD),
    ny = Math.sin(c.yaw * RAD),
    ring = outlineOf(layout),
    fine: [number, number][] = [];
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length]!,
      n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.04));
    for (let k = 0; k < n; k++) fine.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  });
  const along = (p: [number, number]): number => -(p[0] - c.x) * ny + (p[1] - c.y) * nx,
    off = (p: [number, number]): number => (p[0] - c.x) * nx + (p[1] - c.y) * ny - stray(along(p), c.seed);
  const ts = fine.flatMap((p, i) => (off(p) > 0 !== off(fine[(i + 1) % fine.length]!) > 0 ? [along(p)] : [])),
    lo = Math.min(...ts),
    hi = Math.max(...ts),
    line: [number, number][] = [];
  for (let t = lo; t < hi; t += 0.05) {
    const s = stray(t, c.seed);
    line.push([c.x + nx * s - ny * t, c.y + ny * s + nx * t]);
  }
  const at = (side: 1 | -1): Half => {
    // the outline on this side, starting where the crack comes out of it
    const n = fine.length;
    let start = 0;
    while (start < n && !(off(fine[start]!) * side > 0 && off(fine[(start + n - 1) % n]!) * side <= 0)) start++;
    const arc: [number, number][] = [];
    for (let i = 0; i < n; i++) {
      const p = fine[(start + i) % n]!;
      if (off(p) * side > 0) arc.push(p);
    }
    const end = arc[arc.length - 1]!,
      near = line[0]!,
      back =
        Math.hypot(near[0] - end[0], near[1] - end[1]) <
        Math.hypot(line[line.length - 1]![0] - end[0], line[line.length - 1]![1] - end[1])
          ? line
          : [...line].reverse(),
      outline = [...arc, ...back];
    let area = 0,
      mx = 0,
      my = 0;
    outline.forEach((a, i) => {
      const b = outline[(i + 1) % outline.length]!,
        k = a[0] * b[1] - b[0] * a[1];
      area += k;
      mx += (a[0] + b[0]) * k;
      my += (a[1] + b[1]) * k;
    });
    return {
      side,
      middle: [mx / (3 * area), my / (3 * area)],
      by: [nx * GAP * side, ny * GAP * side],
      turn: -TURN * side,
      outline,
    };
  };
  return [at(1), at(-1)];
}
/** Where a point of the whole board is now, `k` of the way through the break, and the way back. */
export function moved(h: Half, x: number, y: number, k = 1): [number, number] {
  const c = Math.cos(h.turn * k),
    s = Math.sin(h.turn * k),
    dx = x - h.middle[0],
    dy = y - h.middle[1];
  return [h.middle[0] + h.by[0] * k + dx * c - dy * s, h.middle[1] + h.by[1] * k + dx * s + dy * c];
}
export function before(h: Half, x: number, y: number): [number, number] {
  const c = Math.cos(h.turn),
    s = Math.sin(h.turn),
    dx = x - h.middle[0] - h.by[0],
    dy = y - h.middle[1] - h.by[1];
  return [h.middle[0] + dx * c + dy * s, h.middle[1] - dx * s + dy * c];
}
/** Which side of the crack a point is on. */
export const sideOf = (c: Crack, x: number, y: number): 1 | -1 =>
  (x - c.x) * Math.cos(c.yaw * RAD) + (y - c.y) * Math.sin(c.yaw * RAD) >= 0 ? 1 : -1;
/** Has a point of the old board come to lie past the torn edge of its half? */
export const overCrack = (c: Crack, x: number, y: number, side: 1 | -1): boolean => {
  const n = [Math.cos(c.yaw * RAD), Math.sin(c.yaw * RAD)] as const,
    dx = x - c.x,
    dy = y - c.y;
  return side * (dx * n[0] + dy * n[1] - stray(-dx * n[1] + dy * n[0], c.seed)) < 0;
};

/** Counts blows on bare board, spot by spot. */
export class Wearing {
  spots: Wear[] = [];
  constructor(private layout: LayoutId) {}
  /** Returns the spot that was hit. The board is too strong right at its edge, so a crack never leaves a sliver. */
  hit(x: number, y: number, yaw: number, seed: number): Wear {
    const n: Vec3 = [Math.cos(yaw * RAD), Math.sin(yaw * RAD), 0];
    let s = this.spots.find((o) => {
      const dx = x - o.x,
        dy = y - o.y;
      return (
        Math.abs(dx * n[0] + dy * n[1]) < SAME_SPOT.across &&
        Math.abs(-dx * n[1] + dy * n[0]) < SAME_SPOT.along &&
        Math.abs(yaw - o.yaw) < 25
      );
    });
    if (!s) {
      const [w, h] = BOARD[this.layout];
      s = {
        x: clamp(x, -w / 2 + 0.8, w / 2 - 0.8),
        y: clamp(y, -h / 2 + 0.8, h / 2 - 0.8),
        yaw,
        hits: 0,
        level: 0,
        seed,
      };
      this.spots.push(s);
      if (this.spots.length > 24)
        this.spots.splice(
          this.spots.reduce((a, o, i, l) => (o.hits < l[a]!.hits && i < l.length - 1 ? i : a), 0),
          1,
        );
    }
    s.hits++;
    s.level = Math.min(1, s.hits / BREAK_AFTER);
    return s;
  }
}
