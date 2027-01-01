import { clamp, smooth, type Quat, type Vec3 } from '../math';
import type { Solid } from '../cut/solid';

/** How bent the fish is. H head, T tail, F both ends together, C arch, W twist; HP and TP lift the head and tail off the board; HS and TS move the place where the head and tail bend toward the middle. */
export type Bend = Record<'H' | 'T' | 'F' | 'C' | 'W' | 'HP' | 'TP' | 'HS' | 'TS', number>;
const KEYS = ['H', 'T', 'F', 'C', 'W', 'HP', 'TP', 'HS', 'TS'] as const;
const FROM = -2.7,
  N = 68,
  DX = 0.1;

const tailM = (x: number): number => smooth(x, -0.1, 1.7);
const headM = (x: number): number => -smooth(-x, -0.6, 1.75);
const foldM = (x: number): number => -Math.tanh(x / 0.62);

/** Springs that pull the fish's shape toward a target. A new dodge only moves the targets, so shapes always blend and never jump. */
export class Pose {
  /** the slight curve it lies in */
  readonly rest = 0.3;
  bend: Bend = { H: 0, T: 0.3, F: 0, C: 0, W: 0, HP: 0, TP: 0, HS: 0, TS: 0 };
  /** how full its chest is, 0 to 1 */
  breath = 0;
  private speed: Bend = { H: 0, T: 0, F: 0, C: 0, W: 0, HP: 0, TP: 0, HS: 0, TS: 0 };
  private hold: Partial<Record<keyof Bend, { to: number; until: number; quick: boolean }>> = {};
  /** centre line and axes at N points along the body; axes are along, back, up */
  c = new Float64Array(N * 3);
  t = new Float64Array(N * 3);
  b = new Float64Array(N * 3);
  u = new Float64Array(N * 3);
  constructor(private weights: number[]) {
    this.frame();
  }

  /** `quick` is for getting out from under the knife. */
  aim(k: keyof Bend, to: number, until: number, quick = false): void {
    this.hold[k] = { to, until, quick };
  }
  /** Takes on a shape at once, to try out where the body would be. */
  set(b: Partial<Bend>): this {
    for (const k of KEYS) this.bend[k] = b[k] ?? 0;
    this.frame();
    return this;
  }
  stiffen(): void {
    this.hold = {};
    this.stiff = true;
  }
  stiff = false;

  /** `frantic` runs from 0 (lying still) to 1. `still` is for reduced motion. */
  step(dt: number, time: number, frantic: number, still: boolean): void {
    const s = Math.sin,
      calm = still || this.stiff,
      wild = calm ? 0 : frantic;
    // out of water its head and tail thrash, each in its own time; at rest nothing moves
    const base: Bend = {
      T: this.rest * (1 - wild) + 0.5 * wild * s(time * 21),
      H: 0.4 * wild * s(time * 19 + 1),
      F: 0,
      C: 0.12 * wild * s(time * 17),
      W: 0.22 * wild * s(time * 13),
      HP: 0,
      TP: 0,
      HS: 0,
      TS: 0,
    };
    this.breath = calm ? 0 : (1 - wild) * (0.5 - 0.5 * Math.cos(time * 3.1));
    this.settled = true;
    for (const k of KEYS) {
      const h = this.hold[k],
        on = !!h && time < h.until,
        goal = on ? h.to : base[k],
        [stiff, damp] = this.stiff
          ? [2200, 80]
          : on
            ? h.quick
              ? k === 'TP' || k === 'HP'
                ? [2600, 88] /* rising takes most of the time the knife needs to come down, so it can be seen */
                : [5200, 104]
              : [1500, 36]
            : [520, 20];
      this.speed[k] += (stiff * (goal - this.bend[k]) - damp * this.speed[k]) * dt;
      this.bend[k] += this.speed[k] * dt;
      if (Math.abs(this.speed[k]) > 0.002 || Math.abs(goal - this.bend[k]) > 0.002) this.settled = false;
    }
    if (!this.settled) this.frame();
  }
  /** nothing is bending: the shape is the same as a moment ago */
  settled = false;
  /** goes up by one whenever the shape changes, breathing aside */
  turns = 0;

  private frame(): void {
    this.turns++;
    const { bend: m, c, t, b, u } = this;
    let x = 0,
      y = 0,
      z = 0,
      wx = 0,
      wy = 0,
      wz = 0;
    for (let i = 0; i < N; i++) {
      const s = FROM + i * DX,
        hm = headM(s - m.HS),
        tm = tailM(s + m.TS),
        yaw = m.H * hm + m.T * tm + m.F * foldM(s),
        pit = m.C * Math.tanh(s / 1.3) + m.TP * tm - m.HP * hm,
        tw = m.W * Math.sin(s * 0.8 + 0.4);
      const cy = Math.cos(yaw),
        sy = Math.sin(yaw),
        cp = Math.cos(pit),
        sp = Math.sin(pit),
        ct = Math.cos(tw),
        st = Math.sin(tw),
        j = i * 3;
      t[j] = cp * cy;
      t[j + 1] = cp * sy;
      t[j + 2] = sp;
      x += t[j]! * DX;
      y += t[j + 1]! * DX;
      z += sp * DX;
      c[j] = x;
      c[j + 1] = y;
      c[j + 2] = z;
      const ux = -sp * cy,
        uy = -sp * sy,
        uz = cp; // t x b with b = (-sin, cos, 0)
      b[j] = -sy * ct + ux * st;
      b[j + 1] = cy * ct + uy * st;
      b[j + 2] = uz * st;
      u[j] = ux * ct + sy * st;
      u[j + 1] = uy * ct - cy * st;
      u[j + 2] = uz * ct;
      const w = this.weights[i]!;
      wx += w * x;
      wy += w * y;
      wz += w * z;
    }
    for (let j = 0; j < N * 3; j += 3) {
      c[j] = c[j]! - wx;
      c[j + 1] = c[j + 1]! - wy;
      c[j + 2] = c[j + 2]! - wz;
    }
  }
  /** Sample position for a place along the straight fish. */
  static at(x: number): [number, number] {
    const f = clamp((x - FROM) / DX, 0, N - 1.001),
      i = Math.floor(f);
    return [i, f - i];
  }
  static readonly samples = N;
  static xOf(i: number): number {
    return FROM + i * DX;
  }

  point(x: number): Vec3 {
    const [i, f] = Pose.at(x),
      a = i * 3;
    return [0, 1, 2].map((k) => this.c[a + k]! + (this.c[a + 3 + k]! - this.c[a + k]!) * f) as Vec3;
  }
  turn(x: number): Quat {
    const [i, f] = Pose.at(x),
      a = (f > 0.5 ? i + 1 : i) * 3;
    return basis(
      [this.t[a]!, this.t[a + 1]!, this.t[a + 2]!],
      [this.b[a]!, this.b[a + 1]!, this.b[a + 2]!],
      [this.u[a]!, this.u[a + 1]!, this.u[a + 2]!],
    );
  }
}

export function basis(x: Vec3, y: Vec3, z: Vec3): Quat {
  const t = x[0] + y[1] + z[2];
  let q: Quat;
  if (t > 0) {
    const s = Math.sqrt(t + 1) * 2;
    q = [(y[2] - z[1]) / s, (z[0] - x[2]) / s, (x[1] - y[0]) / s, s / 4];
  } else if (x[0] > y[1] && x[0] > z[2]) {
    const s = Math.sqrt(1 + x[0] - y[1] - z[2]) * 2;
    q = [s / 4, (y[0] + x[1]) / s, (z[0] + x[2]) / s, (y[2] - z[1]) / s];
  } else if (y[1] > z[2]) {
    const s = Math.sqrt(1 + y[1] - x[0] - z[2]) * 2;
    q = [(y[0] + x[1]) / s, s / 4, (z[1] + y[2]) / s, (z[0] - x[2]) / s];
  } else {
    const s = Math.sqrt(1 + z[2] - x[0] - y[1]) * 2;
    q = [(z[0] + x[2]) / s, (z[1] + y[2]) / s, s / 4, (x[1] - y[0]) / s];
  }
  const l = Math.hypot(...q);
  return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
}

/** So many places along the body share one ball when a ray is tested against the fish roughly. */
const BALL = 4;
/** Breathing that moves a corner by less than this share of a full breath is too little to see. */
const FAINT = 1e-3;

/** Bends the fish's shapes to follow the pose. */
export class Skin {
  readonly solids: Solid[];
  /** goes up by one whenever every corner has moved */
  bent = 0;
  /** goes up by one whenever only the chest has moved, by breathing */
  breathed = 0;
  private at: { i: Uint16Array; f: Float32Array }[];
  private cor: Uint16Array[];
  /** the corners that breathing moves, and how much of the breath reaches each corner */
  private chest: { list: Uint16Array; puff: Float32Array }[];
  /** how far the fish reaches from its middle line, for each ball */
  private wide = new Float32Array(Math.ceil(N / BALL));
  private shown: { pose: Pose; turns: number; breath: number } | null = null;
  constructor(
    private rest: Solid[],
    private mid: number,
    private scale: number,
  ) {
    this.solids = rest.map((s) => ({ ...s, pos: s.pos.slice(), nor: s.nor.slice() }));
    this.at = rest.map((s) => {
      const n = s.pos.length / 3,
        i = new Uint16Array(n),
        f = new Float32Array(n);
      for (let k = 0; k < n; k++) {
        const x = s.pos[k * 3]!,
          r = (x - FROM) / DX;
        i[k] = clamp(Math.floor(r), 0, N - 2);
        f[k] = r - i[k]!;
      }
      return { i, f };
    });
    this.cor = rest.map((s, w) => {
      const o = new Uint16Array(s.tri.length);
      for (let k = 0; k < o.length; k++) {
        const v = s.tri[k]!;
        o[k] = Math.min(N - 1, this.at[w]!.i[v]! + (this.at[w]!.f[v]! > 0.5 ? 1 : 0));
      }
      return o;
    });
    this.chest = rest.map((s) => {
      const puff = new Float32Array(s.pos.length / 3).map((_, v) => Math.exp(-(((s.pos[v * 3]! + 0.95) / 0.62) ** 2)));
      return { puff, list: Uint16Array.from([...puff.keys()].filter((v) => puff[v]! > FAINT)) };
    });
    rest.forEach((s, w) => {
      this.at[w]!.i.forEach((i, v) => {
        const ball = Math.floor(i / BALL),
          out = Math.hypot(s.pos[v * 3 + 1]! * 1.012, (s.pos[v * 3 + 2]! - mid) * 1.07);
        this.wide[ball] = Math.max(this.wide[ball]!, out);
      });
    });
  }
  /** Follows the pose, and does no more than that takes: nothing if it is the same as last time, and only the chest if the fish just breathes. */
  update(pose: Pose): void {
    const { shown } = this,
      same = shown?.pose === pose && shown.turns === pose.turns;
    if (same && shown.breath === pose.breath) return;
    this.shown = { pose, turns: pose.turns, breath: pose.breath };
    this.rest.forEach((s, w) => {
      const { list } = this.chest[w]!;
      if (same) for (const v of list) this.corner(w, v, pose);
      else for (let v = 0; v < s.pos.length / 3; v++) this.corner(w, v, pose);
    });
    if (same) {
      this.breathed++;
      return;
    }
    this.bent++;
    const { t, b, u } = pose;
    this.rest.forEach((s, w) => {
      const R = s.nor,
        M = this.solids[w]!.nor,
        q = this.cor[w]!;
      for (let v = 0; v < q.length; v++) {
        const a = q[v]! * 3,
          x = R[v * 3]!,
          y = R[v * 3 + 1]!,
          z = R[v * 3 + 2]!;
        for (let e = 0; e < 3; e++) M[v * 3 + e] = t[a + e]! * x + b[a + e]! * y + u[a + e]! * z;
      }
    });
  }
  /** Places one corner. */
  private corner(w: number, v: number, { c, b, u, breath }: Pose): void {
    const P = this.rest[w]!.pos,
      O = this.solids[w]!.pos,
      { i, f } = this.at[w]!,
      a = i[v]! * 3,
      g = f[v]!,
      h = 1 - g,
      puff = breath * this.chest[w]!.puff[v]!,
      y = P[v * 3 + 1]! * (1 + 0.012 * puff),
      z = (P[v * 3 + 2]! - this.mid) * (1 + 0.07 * puff);
    for (let e = 0; e < 3; e++)
      O[v * 3 + e] =
        this.scale *
        (c[a + e]! * h +
          c[a + 3 + e]! * g +
          (b[a + e]! * h + b[a + 3 + e]! * g) * y +
          (u[a + e]! * h + u[a + 3 + e]! * g) * z);
  }
  /** Whether a ray comes near enough to be worth testing against every triangle. Never says no to a ray that hits. */
  near({ c }: Pose, o: Vec3, d: Vec3): boolean {
    const k = this.scale,
      dd = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
    for (let j = 0; j < this.wide.length; j++) {
      const a = Math.min(N - 1, j * BALL + BALL / 2) * 3,
        x = c[a]! * k - o[0],
        y = c[a + 1]! * k - o[1],
        z = c[a + 2]! * k - o[2],
        along = x * d[0] + y * d[1] + z * d[2],
        r = (this.wide[j]! + (BALL / 2) * DX) * k + 0.01;
      if (x * x + y * y + z * z - (along * along) / dd < r * r) return true;
    }
    return false;
  }
}
