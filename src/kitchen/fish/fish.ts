import { BOARD, FISH_CATCH, GRAVITY, STEP, type LayoutId } from '../config';
import type { IngredientProfile } from '../ingredients/types';
import { BLADE_COVER, COVER, EDGE, HANDLE_END, type HeightAt } from '../knife/shape';
import { add, axisAngle, clamp, dot, mul, rotate, smooth, sub, unit, RAD, type Quat, type Vec3 } from '../math';
import type { Physics } from '../physics/world';
import type { Random } from '../random';
import { boxOf, type Solid } from '../cut/solid';
import { hullOf } from '../cut/pieces';
import { Pose, Skin, type Bend } from './pose';

/** Places along the body that get their own solid shape. */
const JOINTS: [number, number][] = [
  [-1.78, 0.36],
  [-1.08, 0.36],
  [-0.38, 0.36],
  [0.32, 0.36],
  [1.02, 0.36],
  [1.7, 0.34],
  [2.55, 0.62],
];
/** Places along the body, nose to tail, that have to get out from under the knife. */
const SPOTS = [-2.1, -1.75, -1.35, -0.95, -0.55, -0.15, 0.25, 0.65, 1.05, 1.45, 1.85, 2.25, 2.6, 2.9];
/** How far from the board's edge it keeps. */
const INSIDE = 0.2;
/** One drop of water leaving the fish: where, how fast, and how big. */
export interface Spray {
  p: Vec3;
  v: Vec3;
  r: number;
}
/** Where the knife is coming down: the middle of its edge, and the direction across it. */
export interface Blade {
  at: Vec3;
  n: Vec3;
}

/**
 * The fish. The brain decides, springs bend the shape, and one physics body does the flying, landing and shoving.
 */
export class Fish {
  readonly body: number;
  readonly pose: Pose;
  readonly skin: Skin;
  readonly mid: number;
  p: Vec3;
  q: Quat;
  p0: Vec3;
  q0: Quat;
  /** 0 calm, 1 frantic */
  frantic = 0;
  state: 'calm' | 'dodging' | 'caught' = 'calm';
  spray: Spray[] = [];
  slaps: { x: number; y: number; power: number }[] = [];
  private v: Vec3 = [0, 0, 0];
  private acts: { at: number; run: () => void }[] = [];
  /** the hop under way: from where, which way, how far and for how long. Until `sure` nothing may hold it back, because the knife is coming down. */
  private hop = {
    at: -9,
    sure: -1,
    air: 0.01,
    from: [0, 0, 0] as Vec3,
    way: [0, 0, 0] as Vec3,
    far: 0,
    vz: 0,
    blade: null as Blade | null,
  };
  /** Rearing up: the far end of the body lies still at one spot, while the end that was aimed at whips up out of the way. */
  private plant: { x: number; at: Vec3; until: number; from: number; by: Vec3; quick: number; q: Quat } | null = null;
  /** a second set of springs for trying out shapes before taking one on */
  private trial: Pose;
  private spin = { until: -1, w: [0, 0, 0] as Vec3 };
  private now = 0;
  private lastSlap = 0;
  private flops = 0;
  private drape = -1;
  private twitch = 5;
  /** half its height and half its thickness at every spot */
  private wide: number[];
  private thick: number[];
  private k: number;

  constructor(
    private physics: Physics,
    private rng: Random,
    readonly profile: IngredientProfile,
    readonly rest: Solid[],
    private layout: LayoutId,
  ) {
    const box = boxOf(rest.slice(0, 1)),
      place = profile.place[layout],
      k = (this.k = place.scale);
    this.mid = (box.lo[2] + box.hi[2]) / 2;
    const half = (x: number, s: Solid, e = 1, mid = 0): number => {
      let a = 0;
      for (let j = 0; j < s.pos.length; j += 3)
        if (Math.abs(s.pos[j]! - x) < 0.15) a = Math.max(a, Math.abs(s.pos[j + e]! - mid));
      return a;
    };
    const w = Array.from({ length: Pose.samples }, (_, i) => half(Pose.xOf(i), rest[0]!) ** 2),
      sum = w.reduce((a, b) => a + b, 0);
    this.wide = SPOTS.map((x) => Math.max(...rest.map((s) => half(x, s))) * k);
    this.thick = SPOTS.map((x) => half(x, rest[0]!, 2, this.mid) * k);
    this.pose = new Pose(w.map((v) => v / sum));
    this.trial = new Pose(w.map((v) => v / sum));
    this.skin = new Skin(rest, this.mid, k);
    const shapes = JOINTS.map(([x, reach]) => {
      const pts: Solid[] = rest
        .filter((_, i) => i === 0 || x > 2)
        .map((s) => {
          const keep: number[] = [];
          for (let j = 0; j < s.pos.length; j += 3)
            if (Math.abs(s.pos[j]! - x) < reach + 0.05)
              keep.push((s.pos[j]! - x) * k, s.pos[j + 1]! * k, (s.pos[j + 2]! - this.mid) * k);
          return { ...s, pos: new Float32Array(keep) };
        });
      return hullOf(pts.filter((s) => s.pos.length));
    });
    const c = this.pose.point(0);
    this.q = this.q0 = axisAngle([0, 0, 1], place.rot * RAD);
    this.p = this.p0 = add([place.x, place.y, this.mid * k + 0.01], rotate(this.q, mul(c, -k)));
    const b = profile.body;
    this.body = physics.add(
      shapes,
      this.p,
      this.q,
      { density: b.density, friction: b.grip, bounce: b.bounce, linearDamping: 0.3, angularDamping: b.spinLoss },
      true,
    );
    this.shape();
    this.skin.update(this.pose);
  }

  private shape(): void {
    if (this.pose.settled) return;
    JOINTS.forEach(([x], i) =>
      this.physics.moveShape(this.body, i, mul(this.pose.point(x), this.k), this.pose.turn(x)),
    );
  }
  private world(x: number, pose = this.pose): Vec3 {
    return add(this.p, rotate(this.q, mul(pose.point(x), this.k)));
  }
  /** How far it would have to move, across and up the board, for all of it to be over the board. */
  private outside(pose = this.pose, by: Vec3 = [0, 0, 0]): [number, number] {
    const [mx, my] = BOARD[this.layout].map((v) => v / 2 - INSIDE) as [number, number];
    let l = 0,
      r = 0,
      d = 0,
      u = 0;
    SPOTS.forEach((x, i) => {
      const [a, b] = add(this.world(x, pose), by),
        w = this.wide[i]!;
      l = Math.max(l, w - mx - a);
      r = Math.max(r, a + w - mx);
      d = Math.max(d, w - my - b);
      u = Math.max(u, b + w - my);
    });
    return [l - r, d - u];
  }
  /** How deep its lowest part is in the board. Bending is not something the physics can stop, so this has to. */
  private sunk(): number {
    let most = 0;
    SPOTS.forEach((x, i) => {
      const turn = this.pose.turn(x),
        b = rotate(this.q, rotate(turn, [0, 1, 0]))[2] * this.wide[i]!,
        u = rotate(this.q, rotate(turn, [0, 0, 1]))[2] * this.thick[i]!;
      most = Math.max(most, 0.8 * Math.hypot(b, u) - this.world(x)[2]);
    });
    return most;
  }
  /** Which side it lies on: 1 or -1. */
  private side(): number {
    return rotate(this.q, [0, 0, 1])[2] >= 0 ? 1 : -1;
  }
  /** The whole body, nose to tail, seen from the knife: how far across the edge and along it each part is, and how wide it is there. */
  private seenFrom({ at, n }: Blade, ahead = 0, pose = this.pose): { off: number; along: number; r: number }[] {
    const { at: from, air, way, far } = this.hop,
      t = this.now - from,
      by: Vec3 =
        t < air
          ? mul(way, far * (travelled((t + ahead) / air) - travelled(t / air)))
          : mul([this.v[0], this.v[1], 0], Math.min(ahead, 0.06));
    return SPOTS.map((x, i) => {
      const d = sub(add(this.world(x, pose), by), at);
      return { off: dot(d, n), along: dot(d, [-n[1], n[0], 0]), r: this.wide[i]! };
    });
  }

  /** Will the blade come down on any part of the fish? The handle does not frighten it. */
  under(blade: Blade, ahead: number): boolean {
    const room = this.state === 'dodging' && !this.plant ? 0.35 : 0;
    return [0, ahead / 2, ahead].some((t) =>
      this.seenFrom(blade, t).some(
        ({ off, along, r }) =>
          off > BLADE_COVER[0] - r - room &&
          off < BLADE_COVER[1] + r + room &&
          along > EDGE[0] - r * 0.5 - room &&
          along < EDGE[1] + r * 0.5 + room,
      ),
    );
  }
  /** How much of the edge lies across the body, and how wide the body is there. */
  across(blade: Blade): { under: number; long: number } | null {
    const s = this.seenFrom(blade);
    let best: { under: number; long: number } | null = null;
    for (let i = 1; i < s.length; i++) {
      const a = s[i - 1]!,
        b = s[i]!;
      if (a.off > 0 === b.off > 0) continue;
      const t = a.off / (a.off - b.off),
        mid = a.along + (b.along - a.along) * t,
        r = a.r + (b.r - a.r) * t,
        under = Math.min(mid + r, EDGE[1]) - Math.max(mid - r, EDGE[0]);
      if (under > (best?.under ?? 0)) best = { under, long: 2 * r };
    }
    return best;
  }
  /** Does the edge itself lie across the body? */
  crossed(blade: Blade): boolean {
    const s = this.seenFrom(blade).filter((o) => o.along > EDGE[0] && o.along < EDGE[1]);
    return s.some((o) => o.off < 0) && s.some((o) => o.off > 0);
  }
  /** Decided at the click, never later. */
  tryCatch(): boolean {
    return this.rng.next() < FISH_CATCH;
  }

  /** Which part the blade is coming down on, as a place along the body. */
  private aimOf(blade: Blade): number {
    let x = 0,
      near = Infinity;
    this.seenFrom(blade).forEach((o, i) => {
      if (o.along < EDGE[0] - o.r || o.along > EDGE[1] + o.r) return;
      const d = Math.abs(o.off - (o.off > 0 ? 0.15 : 0));
      if (d < near) {
        near = d;
        x = SPOTS[i]!;
      }
    });
    return x;
  }
  /**
   * Gets out of the way the moment the knife starts down. Aimed at the tail or head, only that end is raised toward the sky and the rest stays where it lies.
   * Aimed at the middle, or when the knife keeps coming (`wild`), it folds and leaps aside. `ground` is the height of what lies at a place.
   */
  dodge(time: number, blade: Blade, contact: number, ground: HeightAt, wild = false): void {
    if (wild || !this.rear(time, blade, contact, ground)) this.leap(time, blade, contact, ground);
  }
  /** Lifts the head or tail over the blade without leaving the spot. False if that would not get it clear. */
  private rear(time: number, blade: Blade, contact: number, ground: HeightAt): boolean {
    if (
      this.p[2] > this.mid * this.k + 0.6 ||
      Math.abs(rotate(this.q, [0, 0, 1])[2]) < 0.94 ||
      time < this.hop.at + this.hop.air
    )
      return false;
    const x = this.aimOf(blade),
      tail = x > 0.2,
      up = this.side(),
      m = 0.06,
      r = this.rng;
    if (Math.abs(x - 0.05) < 0.3) return false;
    // struck close to the middle it also shuffles back a little, without leaving the board
    const fixed = tail ? -1.2 : 1.7,
      at = this.world(fixed),
      back = mul(this.heading(), tail ? 1 : -1);
    let best: Partial<Bend> | null = null,
      least = Infinity,
      shuffle = 0;
    // straight up toward the sky first; only where that would not clear the blade does it curl aside as well
    for (const step of [0, 0.2, 0.4, 0.6])
      for (const s of [0, 0.35, -0.35, 1, -1])
        for (const [much, slide] of [
          [1.35, 0],
          [1.6, 0],
          [1.85, 0],
          [1.6, 0.35],
          [1.9, 0.35],
          [1.8, 0.7],
          [2.1, 0.7],
          [2, 1],
          [2.2, 1],
        ] as const) {
          const side = s * much,
            high = Math.abs(s) < 1 ? much : 0.7,
            bend: Partial<Bend> = tail
              ? { T: side, TP: high * up, TS: slide }
              : { H: side, HP: -high * up, HS: slide, T: this.pose.bend.T },
            body = this.trial.set(bend),
            by = add(sub(at, this.world(fixed, body)), mul(back, step)),
            spots = this.seenFrom(blade, 0, body).map((o) => ({
              off: o.off + dot(by, blade.n),
              along: o.along + by[1] * blade.n[0] - by[0] * blade.n[1],
              r: o.r,
            }));
          if (
            spots.some(
              ({ off, along, r }) =>
                off > BLADE_COVER[0] - r - m &&
                off < BLADE_COVER[1] + r + m &&
                along > EDGE[0] - r - m &&
                along < EDGE[1] + r + m,
            )
          )
            continue;
          const end = add(this.world(tail ? 2.6 : -2, body), by),
            cost =
              much +
              0.6 * slide +
              4 * step +
              1.5 * Math.abs(s) +
              (end[1] > this.p[1] ? 0 : 0.6) +
              2 * smooth(ground(end[0], end[1]), 0.3, 1.2) +
              (this.frantic > 0 ? this.rng.range(0, 0.3) : 0);
          if (cost < least) {
            least = cost;
            best = bend;
            shuffle = step;
          }
        }
    if (!best) return false;
    const down = contact + 0.34,
      key = tail ? 'T' : 'H',
      lift = tail ? 'TP' : 'HP',
      slide = tail ? 'TS' : 'HS';
    this.state = 'dodging';
    this.physics.mayRest(this.body, false);
    this.acts = [];
    this.flops = 0;
    this.spin.until = -1;
    this.hop.sure = contact;
    this.plant = {
      x: fixed,
      at,
      until: down + 0.75,
      from: time,
      by: mul(back, shuffle),
      q: this.q,
      quick: Math.max(0.05, contact - 0.02 - time),
    };
    for (const [k, to] of Object.entries(best) as [keyof Bend, number][]) this.pose.aim(k, to, down, true);
    // up there it sways once, and when the knife is gone it comes back down, slaps the board and wags
    this.acts.push({
      at: contact + 0.06,
      run: () => {
        this.pose.aim(lift, best![lift]! - 0.3 * Math.sign(best![lift]!), down);
        this.pose.aim(key, (best![key] ?? 0) + 0.3 * (best![key] ? -Math.sign(best![key]!) : r.sign()), down);
      },
    });
    this.acts.push({
      at: down,
      run: () => {
        this.pose.aim(key, (tail ? this.pose.rest : 0) + 0.35 * r.sign(), down + 0.16);
        this.pose.aim(lift, 0, down + 0.2);
        this.pose.aim(slide, 0, down + 0.3);
      },
    });
    this.acts.push({
      at: down + 0.11,
      run: () => {
        const e = this.world(tail ? 2.3 : -1.9);
        this.slaps.push({ x: e[0], y: e[1], power: 0.3 });
        this.splash(0.15, tail ? 2 : -1.6);
      },
    });
    return true;
  }
  /** Folds or whips and leaps aside, by as little as it takes. It comes down right beside the blade. */
  private leap(time: number, blade: Blade, contact: number, ground: HeightAt): void {
    this.plant = null;
    const r = this.rng,
      { n } = blade,
      across: Vec3 = [-n[1], n[0], 0],
      [lo, hi] = COVER,
      p = this.p,
      up = this.side(),
      have = Math.max(0.05, contact - 0.02 - time);
    const x = this.aimOf(blade),
      aim = x > 0.9 ? 'tail' : x < -0.75 ? 'head' : 'middle',
      air = r.range(0.33, 0.38),
      gone = travelled(have / air);
    const bends: Partial<Bend>[] = [1, -1].map((s) =>
      aim === 'tail' ? { T: 1.95 * s, TP: 0.5 * up } : aim === 'head' ? { H: 1.8 * s, HP: -0.5 * up } : { F: 1.35 * s },
    );
    const ways: { bend: Partial<Bend>; way: Vec3; far: number; cost: number }[] = [];
    // bent it is clear when the knife lands; it goes on far enough to be clear when it has straightened out again as well
    const flat = this.seenFrom(blade, 0, this.trial.set({})),
      beside0 = flat.filter((o) => o.along > HANDLE_END - o.r && o.along < EDGE[1] + o.r),
      level0 = flat.filter((o) => o.off > lo - o.r && o.off < hi + o.r);
    for (const bend of bends) {
      const body = this.seenFrom(blade, 0, this.trial.set(bend)),
        beside = body.filter((o) => o.along > HANDLE_END - o.r && o.along < EDGE[1] + o.r),
        level = body.filter((o) => o.off > lo - o.r && o.off < hi + o.r),
        most = (a: number[]): number => Math.max(0, ...a);
      // to either side of the blade, or past its tip
      for (const [dir, need, rest] of [
        [n, most(beside.map((o) => hi + o.r - o.off)), most(beside0.map((o) => hi + o.r - o.off))],
        [mul(n, -1), most(beside.map((o) => o.off + o.r - lo)), most(beside0.map((o) => o.off + o.r - lo))],
        [across, most(level.map((o) => EDGE[1] + o.r - o.along)), most(level0.map((o) => EDGE[1] + o.r - o.along))],
      ] as [Vec3, number, number][])
        for (const slip of [-0.9, -0.45, 0, 0.45, 0.9])
          for (const clear of [true, false]) {
            const c = Math.cos(slip),
              s = Math.sin(slip),
              way: Vec3 = [dir[0] * c - dir[1] * s, dir[0] * s + dir[1] * c, 0],
              least = Math.max(0.9, (need + 0.12) / c / gone),
              after = (rest + 0.1) / c;
            if (clear && (after < least || after > 2.7)) continue;
            const far = (clear ? after : least) + r.range(0, 0.3),
              out = this.outside(this.trial.set({ T: this.pose.rest }), mul(way, far)),
              bent = this.outside(this.trial.set(bend), mul(way, far * gone));
            const lost = Math.hypot(...out) + Math.hypot(...bent);
            ways.push({
              bend,
              way,
              far,
              cost: far + 4 * Math.max(0, far - 2.7) + (clear || after < least ? 0 : 1.6) + 12 * lost + r.range(0, 0.5),
            });
          }
    }
    // the shortest way out that is not blocked by tall food
    ways.sort((a, b) => a.cost - b.cost);
    let go = ways[0]!,
      best = Infinity,
      rise = 0;
    for (const w of ways.slice(0, 9)) {
      const land = Math.max(0, ground(p[0] + w.way[0] * w.far, p[1] + w.way[1] * w.far)) + 0.3,
        vz = Math.min((land - p[2]) / air + (GRAVITY * air) / 2, Math.sqrt(2 * GRAVITY * Math.max(0.1, 2.6 - p[2])));
      let hit = 0;
      this.trial.set(w.bend);
      for (const t of [0.35, 0.6, 0.85])
        for (const s of [-1.6, 0, 1.6]) {
          const a = this.world(s, this.trial),
            T = t * air,
            d = w.far * travelled(t);
          hit = Math.max(
            hit,
            ground(a[0] + w.way[0] * d, a[1] + w.way[1] * d) - (p[2] + vz * T - (GRAVITY * T * T) / 2),
          );
        }
      const cost = w.cost + 2.5 * smooth(hit, 0, 0.8);
      if (cost < best) {
        best = cost;
        go = w;
        rise = vz;
      }
    }
    this.hop = { at: time, sure: contact, air, from: p, way: go.way, far: go.far, vz: rise, blade };
    this.state = 'dodging';
    this.physics.mayRest(this.body, false);
    this.frantic = Math.max(this.frantic, 0.6);
    this.flops = 2;
    this.acts = [];
    this.spin.until = -1;
    const later = contact + 0.03,
      h = this.heading(),
      left = Math.max(0.08, time + air - later),
      key = aim === 'tail' ? 'T' : aim === 'head' ? 'H' : 'F',
      whip = go.bend[key]!;
    for (const [k, to] of Object.entries(go.bend) as [keyof Bend, number][])
      this.pose.aim(k, to, k === key ? later + 0.03 : later - 0.03, true);
    // once the blade is down it springs back the other way; folded in the middle, it may also turn over
    this.acts.push({
      at: later + 0.03,
      run: () => {
        if (aim === 'middle') {
          this.pose.aim('F', -0.3 * whip, later + 0.12);
          this.thrash(later + 0.03, 0.8);
        } else this.pose.aim(key, -0.55 * whip, later + 0.14);
      },
    });
    this.acts.push({
      at: later,
      run: () => {
        this.spin = {
          until: time + air,
          w:
            aim === 'middle' && r.next() < 0.6
              ? add(mul(h, (r.sign() * Math.PI) / left), [0, 0, r.range(-1.5, 1.5)])
              : [0, 0, r.range(1, 3) * r.sign()],
        };
      },
    });
  }
  /** It twists as it goes, so on the way it checks that it will really be clear, and goes a little further if not. */
  private steer(t: number): void {
    const hop = this.hop,
      { blade, way } = hop;
    if (!blade) return;
    const left = hop.sure - hop.at - t,
      m = 0.08,
      side = dot(way, blade.n),
      on = -way[0] * blade.n[1] + way[1] * blade.n[0],
      body = this.seenFrom(blade, left);
    let more = 0;
    while (
      more < 1.6 &&
      body.some(({ off, along, r }) => {
        const o = off + side * more,
          a = along + on * more;
        return o > COVER[0] - r - m && o < COVER[1] + r + m && a > HANDLE_END - r - m && a < EDGE[1] + r + m;
      })
    )
      more += 0.08;
    if (!more || more >= 1.6) return;
    const done = travelled(t / hop.air),
      by = Math.min(more, 0.24) / Math.max(0.1, travelled((t + left) / hop.air) - done);
    hop.far += by;
    hop.from = add(hop.from, mul(way, -by * done));
  }
  /** Head and tail swing opposite ways, then back again. */
  private thrash(time: number, k: number): void {
    const s = this.rng.sign(),
      t = 1.25 * k * s,
      h = 1.0 * k * s;
    this.pose.aim('T', t, time + 0.11);
    this.pose.aim('H', h, time + 0.11);
    this.acts.push({
      at: time + 0.115,
      run: () => {
        this.pose.aim('T', -0.8 * t, time + 0.23);
        this.pose.aim('H', -0.8 * h, time + 0.23);
      },
    });
  }

  /** Give up: go straight and drop to the board in time for the blade. */
  surrender(): void {
    this.state = 'caught';
    this.plant = null;
    this.physics.mayRest(this.body, false);
    this.acts = [];
    this.spin.until = -1;
    this.pose.stiffen();
  }

  /** Unit vector from tail to head, level with the board. */
  private heading(): Vec3 {
    const a = this.world(-1.1),
      b = this.world(0.8),
      d = sub(a, b);
    return unit([d[0], d[1], 0]);
  }

  /** One flop on the spot: head and tail swing and it hops a little. Each is weaker than the last. */
  private flop(time: number): void {
    const r = this.rng,
      k = 0.4 + 0.25 * this.flops;
    this.flops--;
    this.frantic = Math.max(this.frantic, 0.5 * k);
    this.thrash(time, k);
    this.physics.nudge(
      this.body,
      [r.range(-0.8, 0.8) * k, r.range(-0.8, 0.8) * k, r.range(5.5, 7) * k],
      [0, 0, r.range(-2.2, 2.2) * k],
    );
  }

  /** A great crash: it is thrown into the air and flops about. */
  startle(time: number): void {
    this.plant = null;
    this.state = 'dodging';
    this.physics.mayRest(this.body, false);
    this.flops = 2;
    this.frantic = 1;
    this.acts = [];
    this.thrash(time, 1);
    this.physics.nudge(this.body, [this.rng.range(-2, 2), this.rng.range(-2, 2), 13], [0, 0, this.rng.range(-3, 3)]);
  }

  step(time: number, still: boolean): void {
    const s = this.physics.read(this.body),
      r = this.rng;
    this.now = time;
    this.p0 = this.p;
    this.q0 = this.q;
    this.p = s.p;
    this.q = s.q;
    this.v = s.v;
    // the whole fish stays over the board, from nose to tail: nothing to pass through, and never hard to reach
    if (!this.plant && this.state !== 'caught') {
      const [x, y] = this.outside();
      if (x || y) {
        const by: Vec3 = [clamp(x, -0.1, 0.1), clamp(y, -0.1, 0.1), 0];
        this.hop.from = add(this.hop.from, by);
        s.p = this.p = add(s.p, by);
        s.v = this.v = [s.v[0] * x < 0 ? 0 : s.v[0], s.v[1] * y < 0 ? 0 : s.v[1], s.v[2]];
        this.physics.place(this.body, s.p, s.q);
        this.physics.setVelocity(this.body, s.v, s.w);
      }
    }
    if (!(s.p[2] > -3)) {
      this.physics.place(this.body, [0, 0, 2], this.q);
      this.physics.setVelocity(this.body, [0, 0, 0], [0, 0, 0]);
    }
    for (const a of this.acts.filter((a) => time >= a.at)) {
      this.acts.splice(this.acts.indexOf(a), 1);
      a.run();
    }
    const hop = this.hop,
      t = time - hop.at;
    if (t < hop.air) {
      // quick at first, then slowing down, so it lands close by
      const speed = (hop.far / hop.air) * pace(t / hop.air);
      if (time < hop.sure) {
        if (t > 0.05 && hop.sure - time > 0.015) this.steer(t);
        this.p = add(add(hop.from, mul(hop.way, hop.far * travelled(t / hop.air))), [
          0,
          0,
          hop.vz * t - (GRAVITY * t * t) / 2,
        ]);
        this.v = [hop.way[0] * speed, hop.way[1] * speed, hop.vz - GRAVITY * t];
        this.physics.place(this.body, this.p, this.q);
        this.physics.setVelocity(this.body, this.v, mul(s.w, 0.8));
      } else {
        const now = Math.hypot(s.v[0], s.v[1]),
          slow = now > speed ? speed / now : 1;
        this.physics.setVelocity(this.body, [s.v[0] * slow, s.v[1] * slow, s.v[2]], s.w);
      }
    }
    if (time < this.spin.until && s.v[2] > -30)
      this.physics.nudge(this.body, [0, 0, 0], mul(sub(this.spin.w, s.w), 0.22));
    if (time < this.drape && ground(this.physics, this.p) > 0.45)
      this.physics.setVelocity(this.body, [s.v[0] * 0.9, s.v[1] * 0.9, s.v[2]], mul(s.w, 0.88));
    if (this.state === 'caught') {
      this.physics.setVelocity(
        this.body,
        [s.v[0] * 0.8, s.v[1] * 0.8, Math.min(s.v[2], this.p[2] > 0.5 ? -14 : 0)],
        mul(s.w, 0.7),
      );
    }
    const speed = Math.hypot(...s.v),
      busy = time < this.drape ? 0 : smooth(speed, 1.5, 7);
    this.frantic = Math.max(this.frantic * 0.975, busy);
    if (this.frantic < 0.03) {
      this.frantic = 0;
      if (this.state === 'dodging' && this.acts.length === 0) {
        this.state = 'calm';
        this.physics.mayRest(this.body, true);
        this.twitch = time + r.range(4, 9);
      }
    }
    if (this.last < -7 && s.v[2] > this.last * 0.4 && time > this.lastSlap + 0.12 && time > hop.sure) {
      this.lastSlap = time;
      this.spin.until = -1;
      const power = clamp(-this.last / 26, 0.25, 1);
      this.slaps.push({ x: this.p[0], y: this.p[1], power });
      hop.air = 0.01;
      this.splash(power);
      const soft = ground(this.physics, this.p) > 0.45; // on top of other food it splats and mostly stays
      if (soft) {
        this.physics.setVelocity(this.body, [s.v[0] * 0.15, s.v[1] * 0.15, Math.min(0, s.v[2])], mul(s.w, 0.15));
        this.drape = time + 0.7;
        this.flops = Math.min(this.flops, 1);
      }
      if (this.flops > 0 && this.state === 'dodging') {
        const at = time + r.range(0.13, 0.3);
        this.acts.push({
          at,
          run: () => {
            this.flop(at);
          },
        });
      }
    }
    this.last = s.v[2];
    this.shed();
    // at rest it lies there and breathes; now and then the end of the tail flicks once
    if (this.state === 'calm' && !still && time > this.twitch) {
      this.pose.aim('T', this.pose.rest + r.range(0.14, 0.24), time + 0.07);
      this.twitch = time + r.range(6, 13);
    }
    this.pose.step(STEP, time, this.frantic, still);
    this.shape();
    const { plant } = this;
    if (plant) {
      if (time > plant.until) this.plant = null;
      if (time > this.hop.sure + 0.12) {
        const [x, y] = this.outside();
        plant.at = add(plant.at, [clamp(x, -0.05, 0.05), clamp(y, -0.05, 0.05), 0]);
      }
      /* the knife is on its way up: slip back over the board */ this.q = plant.q;
      this.p = add(
        this.p,
        sub(add(plant.at, mul(plant.by, smooth((time - plant.from) / plant.quick))), this.world(plant.x)),
      );
      this.physics.place(this.body, this.p, this.q);
      this.physics.setVelocity(this.body, [0, 0, 0], [0, 0, 0]);
    }
    if (this.state === 'dodging') {
      const up = Math.min(0.3, this.sunk() - 0.03);
      if (up > 0) {
        this.p = [this.p[0], this.p[1], this.p[2] + up];
        if (this.plant) this.plant.at = add(this.plant.at, [0, 0, up]);
        const now = this.physics.read(this.body);
        this.physics.place(this.body, this.p, this.q);
        this.physics.setVelocity(this.body, [now.v[0], now.v[1], Math.max(0, now.v[2])], now.w);
      }
    }
  }
  private last = 0;
  private ends: Vec3[] = [];
  /** Water is flung off the tips of the tail and head, the way they are moving at that moment. */
  private shed(): void {
    const r = this.rng;
    [2.75, -2.25].forEach((x, i) => {
      const at = this.world(x),
        was = this.ends[i] ?? at;
      this.ends[i] = at;
      if (this.state !== 'dodging') return;
      const v = mul(sub(at, was), 1 / STEP),
        fast = Math.hypot(...v);
      if (fast < 14 || r.next() > Math.min(0.22, (fast - 14) * 0.007)) return;
      const k = Math.min(0.5, 13 / fast) * r.range(0.75, 1.1);
      this.spray.push({
        p: at,
        v: [v[0] * k + r.gauss() * 0.5, v[1] * k + r.gauss() * 0.5, Math.max(1.5, v[2] * k) + r.range(1, 4)],
        r: size(r),
      });
    });
  }
  /** Coming down hard squeezes a low ring of drops out from under it. */
  private splash(power: number, where?: number): void {
    const r = this.rng,
      n = Math.round(3 + 5 * power),
      turn = r.range(0, 6.28);
    for (let i = 0; i < n; i++) {
      const a = turn + ((i + r.range(-0.3, 0.3)) * Math.PI * 2) / n,
        out = r.range(3, 6.5) * (0.5 + 0.5 * power),
        x = where ?? r.range(-1.5, 2.2),
        at = this.world(x);
      this.spray.push({
        p: [at[0] + Math.cos(a) * 0.35, at[1] + Math.sin(a) * 0.35, Math.max(0.1, at[2] - 0.2)],
        v: [Math.cos(a) * out, Math.sin(a) * out, r.range(4, 9) * (0.5 + 0.5 * power)],
        r: size(r) * 0.85,
      });
    }
  }
}
/** Mostly small drops and now and then a big one. */
const size = (r: Random): number => 0.035 + 0.075 * r.next() ** 2.4;
/** How far along a hop is, and how fast it goes, at a share of its time. */
const travelled = (t: number): number => 1 - (1 - clamp(t, 0, 1)) ** 3;
const pace = (t: number): number => 3 * (1 - clamp(t, 0, 1)) ** 2;
/** Height of the food right under a point. */
const ground = (w: Physics, p: Vec3): number => w.heightAt(p[0], p[1], { fish: false, room: false });
