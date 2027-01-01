import { clamp } from '../math';

/** How worked up the kitchen is. Only quick clicks add up; cuts 0.4 s apart leave it at zero. */
export class Heat {
  private level = 0;
  private last = -Infinity;
  hit(time: number): number {
    const gap = time - this.last;
    this.level = Number.isFinite(gap) ? (this.level + 1) * Math.exp(-gap / 0.25) : 0;
    this.last = time;
    return clamp((this.level - 0.25) / 0.58, 0, 1);
  }
  reset(): void {
    this.level = 0;
    this.last = -Infinity;
  }
}

export interface Thump {
  t: number;
  x: number;
  y: number;
  power: number;
  heat: number;
}
export const WAVE_SPEED = 55;
/** When and how hard a thump reaches a place on the board. */
export const arrival = (w: Thump, x: number, y: number): { at: number; strength: number } => {
  const d = Math.hypot(x - w.x, y - w.y);
  return { at: w.t + d / WAVE_SPEED, strength: w.power * Math.exp(-d / 7) };
};
/** How far the view has dropped away, in board units. Straight back only, never sideways, and nothing at all for calm cuts. */
export function viewDrop(waves: readonly Thump[], time: number): number {
  let z = 0;
  for (const w of waves) {
    const a = time - w.t;
    if (w.heat > 0 && a >= 0 && a < 0.5) z = z * 0.35 + 0.62 * w.heat * Math.exp(-a / 0.085) * Math.cos(a * 52);
  }
  return z;
}
