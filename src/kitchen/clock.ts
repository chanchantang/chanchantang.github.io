import { STEP, MAX_STEPS } from './config';

/** Fixed-step clock. A slow device runs in slow motion instead of glitching; `freeze` holds time still for a beat at contact. */
export class Clock {
  /** Simulated seconds, frozen moments excluded. */
  time = 0;
  /** How far the picture is between the last two steps, 0 to 1. */
  alpha = 0;
  private left = 0;
  private hold = 0;
  freeze(seconds: number): void {
    this.hold = Math.max(this.hold, seconds);
  }
  get frozen(): boolean {
    return this.hold > 0;
  }
  /** Advances by a real frame time and calls `step` once per fixed step. Returns how many steps ran. */
  advance(dt: number, step: () => void): number {
    let d = Math.max(0, dt);
    if (this.hold > 0) {
      const h = Math.min(this.hold, d);
      this.hold -= h;
      d -= h;
      if (this.hold < 1e-6) this.hold = 0;
    }
    this.left += d;
    let n = 0;
    while (this.left >= STEP - 1e-9 && n < MAX_STEPS) {
      this.left -= STEP;
      this.time += STEP;
      n++;
      step();
      if (this.hold > 0) break;
    }
    if (n === MAX_STEPS) this.left = Math.min(this.left, STEP);
    this.alpha = Math.min(1, Math.max(0, this.left / STEP));
    return n;
  }
}
