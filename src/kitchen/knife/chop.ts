import { clamp, lerp, smooth } from '../math';

/** How the knife is held, apart from where it is. Angles in degrees; `lift` is the edge's height, `push` a forward slide. */
export interface Grip {
  yaw: number;
  roll: number;
  pitch: number;
  lift: number;
  push: number;
}
export const HELD: Grip = { yaw: 3, roll: 48, pitch: 7, lift: 1.25, push: 0 };
export const mixGrip = (a: Grip, b: Grip, t: number): Grip => ({
  yaw: lerp(a.yaw, b.yaw, t),
  roll: lerp(a.roll, b.roll, t),
  pitch: lerp(a.pitch, b.pitch, t),
  lift: lerp(a.lift, b.lift, t),
  push: lerp(a.push, b.push, t),
});

const FALL = 0.05,
  PRESS = 0.055;
/**
 * One press of the button. For every stroke: when the edge meets the food (`enter`), how high the food stands there (`top`) and when it meets the board (`hits`).
 * `upright` is how far the blade straightens in the cut, `vary` makes each stroke slightly its own.
 */
export interface Strokes {
  from: Grip;
  start: number;
  enter: number[];
  hits: number[];
  top: number[];
  vary: number[];
  yaw: number;
  upright: number;
  floor: number;
  /** keeps the handle clear of food lying under it */ tilt: number;
}

/**
 * Wind up, fall to the food, push through it, land, rock forward, draw back. Between strokes the edge always clears the food it passes over.
 * Returns null once it has finished and the hand is free.
 */
export function chopGrip(s: Strokes, time: number, rest: Grip, recover: number): Grip | null {
  const g = path(s, time, rest, recover);
  if (!g || !s.tilt) return g;
  const last = s.hits[s.hits.length - 1]! + PRESS,
    on = time < s.enter[0]! ? smooth(time, s.start, s.enter[0]! - 0.02) : 1 - smooth(time, last, last + recover);
  return { ...g, pitch: g.pitch + s.tilt * on };
}
function path(s: Strokes, time: number, rest: Grip, recover: number): Grip | null {
  const { yaw, floor, hits, enter, top, vary, upright } = s,
    n = hits.length,
    last = hits[n - 1]!,
    press = PRESS,
    on = floor + 0.015,
    lean = 60 + upright;
  const low: Grip = { yaw, roll: lean, pitch: 5, lift: on, push: 0 },
    end: Grip = { yaw, roll: lean + 1, pitch: 2, lift: on, push: 0.15 };
  // on the way through the food: slow at first while it resists, then it gives
  const through = (i: number): Grip => {
    const u = clamp((time - enter[i]!) / Math.max(0.001, hits[i]! - enter[i]!), 0, 1);
    return { yaw, roll: lean, pitch: lerp(9, 5, u), lift: on + top[i]! * (1 - u ** 1.5), push: lerp(-0.09, 0, u) };
  };
  if (time < enter[0]!) {
    const v = vary[0]!,
      high: Grip = {
        yaw,
        roll: 38,
        pitch: 19 + 2 * v,
        lift: floor + Math.max(2.3, top[0]! + 1.1) + 0.2 * v,
        push: -0.24,
      },
      meet: Grip = { yaw, roll: lean, pitch: 9, lift: on + top[0]!, push: -0.09 },
      from = Math.max(s.start + 0.001, enter[0]! - FALL);
    if (time < from) return mixGrip(s.from, high, smooth(time, s.start, from));
    const u = 1 - (enter[0]! - time) / (enter[0]! - from);
    return mixGrip(high, meet, u * u);
  }
  for (let i = 0; i < n; i++) {
    if (time < hits[i]!) return through(i);
    if (i === n - 1) break;
    const a = hits[i]!,
      b = enter[i + 1]!;
    if (time < b) {
      // up and over
      const u = (time - a) / Math.max(0.001, b - a),
        v = vary[i + 1]!,
        clear = Math.max(top[i]!, top[i + 1]!) + 0.16 + 0.12 * v,
        rise = 1 - (1 - Math.min(1, u / 0.45)) ** 2,
        fall = u < 0.45 ? 0 : ((u - 0.45) / 0.55) ** 2;
      return {
        yaw: yaw + 1.2 * v * Math.sin(Math.PI * u),
        roll: lean - 9 * Math.sin(Math.PI * u),
        pitch: 5 + (7 + 2 * v) * Math.sin(Math.PI * u),
        lift: on + lerp(clear * rise, top[i + 1]!, fall),
        push: -0.09 * u,
      };
    }
  }
  if (time < last + press) return mixGrip(low, end, (time - last) / press);
  const u = clamp((time - last - press) / recover, 0, 1);
  return u >= 1 ? null : mixGrip(end, { ...rest, yaw: lerp(yaw, rest.yaw, smooth(u, 0.3, 1)) }, 1 - (1 - u) ** 2.2);
}
