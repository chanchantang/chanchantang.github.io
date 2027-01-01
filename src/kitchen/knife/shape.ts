import { rotate, RAD, axisAngle, type Vec3 } from '../math';
import type { Grip } from './chop';

/** Size of the knife compared with its model, and how far its tip is from the middle of the edge. */
export const SIZE = 0.74;
export const TIP = 2.25 * SIZE;
/** The edge runs from the heel to the tip, measured from the pointer; the handle goes on below the heel. */
export const EDGE: readonly [number, number] = [-1.95 * SIZE, 2.2 * SIZE];
export const HANDLE_END = -5.15 * SIZE;
/** Seen from above while it cuts, the blade and handle cover this much to the edge's left (-) and right (+). */
export const COVER: readonly [number, number] = [-0.24, 0.84];
/** The same for the blade alone. */
export const BLADE_COVER: readonly [number, number] = [-0.14, 0.5];

/** Where a point of the knife's model is, measured from the spot under the middle of the edge. The same sums as the drawing uses. */
export function knifePoint(g: Grip, l: Vec3): Vec3 {
  const turn = ([x, y, z]: Vec3): Vec3 => {
      const cr = Math.cos(g.roll * RAD),
        sr = Math.sin(g.roll * RAD),
        cp = Math.cos(g.pitch * RAD),
        sp = Math.sin(g.pitch * RAD);
      const a = (x * cr - z * sr) * SIZE,
        c = (x * sr + z * cr) * SIZE,
        b = y * SIZE - TIP;
      return [a, b * cp + c * sp + TIP, -b * sp + c * cp];
    },
    p = turn(l),
    e = turn([0.05, 0, 0]);
  const [x, y] = rotate(axisAngle([0, 0, 1], g.yaw * RAD), [p[0] - e[0], p[1] - e[1] + g.push, 0]);
  return [x, y, g.lift + p[2]];
}
/** Places along the blade's edge and flat, then along the underside of the handle: what could run into something below. */
const BLADE: Vec3[] = [-1.9, -1.45, -1, -0.5, 0, 0.5, 1, 1.45, 1.9, 2.2].flatMap((y): Vec3[] => [
  [0.05, y, 0],
  [0.55, Math.min(y, 1.8), -0.05],
]);
const HANDLE: Vec3[] = [-2.2, -2.8, -3.4, -4, -4.6, -5.1].flatMap((y): Vec3[] => [
  [0.5, y, -0.24],
  [0.94, y, -0.2],
]);

export type HeightAt = (x: number, y: number) => number;
/** How high the knife must be held so that no part of it goes into what lies below. */
export function liftToClear(g: Grip, x: number, y: number, height: HeightAt, gap: number): number {
  let lift = -Infinity;
  for (const l of [...BLADE, ...HANDLE]) {
    const p = knifePoint({ ...g, lift: 0 }, l);
    lift = Math.max(lift, height(x + p[0], y + p[1]) + gap - p[2]);
  }
  return lift;
}
/** How far the handle must tilt up so it clears what lies under it when the blade is down. */
export function tiltToClear(g: Grip, x: number, y: number, height: HeightAt): number {
  for (let t = 0; t < 26; t += 2)
    if (
      HANDLE.every((l) => {
        const p = knifePoint({ ...g, pitch: g.pitch + t }, l);
        return p[2] > height(x + p[0], y + p[1]) + 0.04;
      })
    )
      return t;
  return 26;
}
