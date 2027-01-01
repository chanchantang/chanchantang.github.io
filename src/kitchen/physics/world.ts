import RAPIER from '@dimforge/rapier3d-compat';
import { GAP, type Crack } from '../board';
import {
  BOARD,
  COUNTER_Z,
  GRAVITY,
  PROPS,
  PROP_SIZE,
  STEP,
  type LayoutId,
  type PropName,
  type PropPlace,
} from '../config';
import { qmul, turnTo, type Quat, type Vec3 } from '../math';
import { pause } from '../pause';

export interface BodyOptions {
  density: number;
  friction: number;
  bounce: number;
  linearDamping: number;
  angularDamping: number;
}
/** A round slice: middle, the direction across its faces, half its thickness, and its radius. */
export interface Disc {
  middle: Vec3;
  axis: Vec3;
  half: number;
  radius: number;
}
export interface State {
  p: Vec3;
  q: Quat;
  v: Vec3;
  w: Vec3;
  asleep: boolean;
}

/** How a body comes to rest: its own damping, how calm it is (0 to 4), where it was when last looked at, and whether it is held in place now. `free` bodies are never held. `since` is the time since it was last really knocked. */
interface Damping {
  linear: number;
  angular: number;
  still: number;
  wait: number;
  at: number[];
  held: boolean;
  free: boolean;
  radius: number;
  since: number;
  corners: Float32Array;
}

/** Who can touch whom: food with food, the fish and the closed-off board; the fish with food and the whole counter. */
const groups = (is: number, meets: number): number => ((is << 16) | meets) >>> 0;
const FOOD = groups(1, 1 | 2 | 4),
  FISH = groups(2, 1 | 8 | 16),
  ROOM = groups(4, 1),
  OUTSIDE = groups(8, 2),
  EDGES = groups(16, 2);

/** The only file that knows which physics engine is used. Bodies are handed out as plain numbers. */
export class Physics {
  private world: RAPIER.World;
  private bodies = new Map<number, RAPIER.RigidBody>();
  private damping = new Map<number, Damping>();
  static async load(): Promise<void> {
    await RAPIER.init();
    await pause();
    // A browser only prepares the engine's code when it is first used, which takes longer than the step itself. So two boxes
    // meet on a floor now, while the pictures are still on their way, and not when everything waits for the kitchen.
    const w = new RAPIER.World({ x: 0, y: 0, z: -GRAVITY });
    w.createCollider(RAPIER.ColliderDesc.cuboid(5, 5, 1).setTranslation(0, 0, -1));
    for (const [x, shape] of [
      [0, RAPIER.ColliderDesc.cuboid(0.5, 0.5, 0.5)],
      [0.8, RAPIER.ColliderDesc.convexHull(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1]))],
    ] as const)
      if (shape) w.createCollider(shape, w.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(x, 0, 0.45)));
    for (let i = 0; i < 3; i++) w.step();
    w.free();
  }

  constructor(layout: LayoutId) {
    this.world = new RAPIER.World({ x: 0, y: 0, z: -GRAVITY });
    this.world.timestep = STEP;
    this.world.numSolverIterations = 6;
    this.world.integrationParameters.contact_natural_frequency = 60; // pieces that press into each other part quickly
    const [w, h] = BOARD[layout],
      box = (
        hx: number,
        hy: number,
        hz: number,
        x: number,
        y: number,
        z: number,
        f: number,
        group: number,
        turn = 0,
      ): RAPIER.Collider => {
        return this.world.createCollider(
          RAPIER.ColliderDesc.cuboid(hx, hy, hz)
            .setTranslation(x, y, z)
            .setRotation({ x: 0, y: 0, z: Math.sin(turn / 2), w: Math.cos(turn / 2) })
            .setFriction(f)
            .setRestitution(0)
            .setCollisionGroups(group),
        );
      };
    // food stays on the board: a floor at board height and a wall at each edge
    const t = 2,
      wx = w / 2 - 0.06,
      wy = h / 2 - 0.06;
    const top = box(20, 20, 2, 0, 0, -2, 0.8, ROOM);
    box(t, 20, 15, wx + t, 0, 15, 0.1, ROOM);
    box(t, 20, 15, -wx - t, 0, 15, 0.1, ROOM);
    box(20, t, 15, 0, wy + t, 15, 0.1, ROOM);
    box(20, t, 15, 0, -wy - t, 15, 0.1, ROOM);
    // the fish has the real board and invisible walls at its edges; the counter and the things on it are there for the knife to land on
    const vx = w / 2,
      vy = h / 2;
    box(w / 2, h / 2, 0.4, 0, 0, -0.4, 0.8, OUTSIDE);
    box(30, 30, 2, 0, 0, COUNTER_Z - 2, 0.7, OUTSIDE);
    box(t, 20, 20, vx + t, 0, 18, 0.1, EDGES);
    box(t, 20, 20, -vx - t, 0, 18, 0.1, EDGES);
    box(20, t, 20, 0, vy + t, 18, 0.1, EDGES);
    box(20, t, 20, 0, -vy - t, 18, 0.1, EDGES);
    for (const [id, p] of Object.entries(PROPS[layout]) as [PropName, PropPlace][]) {
      const { half, tall } = PROP_SIZE[id],
        k = p.scale,
        c = box(
          half[0] * k * (id === 'bowl' || id === 'dish' ? 0.86 : 1),
          half[1] * k * (id === 'bowl' || id === 'dish' ? 0.86 : 1),
          (tall * k) / 2,
          p.x,
          p.y,
          COUNTER_Z + (tall * k) / 2,
          0.5,
          OUTSIDE,
          (p.rot * Math.PI) / 180,
        );
      this.props.push([c, p.x, p.y]);
    }
    this.floor = top;
  }

  private floor: RAPIER.Collider;
  private halves: RAPIER.Collider[] = [];
  /** the gap between the halves of a broken board */
  private gap: Crack | null = null;
  /** Breaks the floor the food lies on in two. Small things can fall between the halves, down to the counter; the fish is too big to. */
  split(c: Crack): void {
    this.gap = c;
    this.floor.setEnabled(false);
    const a = (c.yaw * Math.PI) / 180,
      turn = { x: 0, y: 0, z: Math.sin(a / 2), w: Math.cos(a / 2) };
    // plain boxes: large free shapes let things sink into them slowly
    for (const [x, y, z] of [
      [0, 0, COUNTER_Z - 2],
      ...[1, -1].map((s) => [c.x + Math.cos(a) * s * (GAP + 20), c.y + Math.sin(a) * s * (GAP + 20), -2]),
    ] as Vec3[])
      this.halves.push(
        this.world.createCollider(
          RAPIER.ColliderDesc.cuboid(20, 30, 2)
            .setTranslation(x, y, z)
            .setRotation(turn)
            .setFriction(0.8)
            .setRestitution(0)
            .setCollisionGroups(ROOM),
        ),
      );
    for (const id of this.bodies.keys()) this.letGo(id);
  }
  mend(): void {
    this.gap = null;
    for (const k of this.halves.splice(0)) this.world.removeCollider(k, false);
    this.floor.setEnabled(true);
  }
  private inGap(x: number, y: number): boolean {
    const c = this.gap;
    return (
      !!c &&
      Math.abs((x - c.x) * Math.cos((c.yaw * Math.PI) / 180) + (y - c.y) * Math.sin((c.yaw * Math.PI) / 180)) < GAP
    );
  }

  private props: [RAPIER.Collider, number, number][] = [];
  /** Moves the things beside the board outward. */
  spread(by: number): void {
    for (const [c, x, y] of this.props) c.setTranslation({ x: x + Math.sign(x) * by, y, z: c.translation().z });
  }

  /**
   * Adds a body made of one or more convex shapes, each given as xyz points around the body's own origin, or as a round slice.
   * Round slices become two crossed squares, an eight-cornered star. The engine tests boxes against each other exactly, while its test for free shapes lets thin slices sink into one another and shiver there.
   */
  add(shapes: (Float32Array | Disc)[], p: Vec3, q: Quat, o: BodyOptions, fish = false): number {
    const b = this.world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(p[0], p[1], p[2])
        .setRotation({ x: q[0], y: q[1], z: q[2], w: q[3] })
        .setLinearDamping(o.linearDamping)
        .setAngularDamping(o.angularDamping)
        .setCcdEnabled(!fish),
    ); // the fish often lies against things, where that check would hold it in place
    for (const s of shapes) {
      const some = s instanceof Float32Array ? [RAPIER.ColliderDesc.convexHull(s) ?? boxAround(s)] : boxesOf(s),
        density = s instanceof Float32Array ? o.density : o.density / 1.32; // the crossed boxes share their middle
      for (const d of some)
        this.world.createCollider(
          d
            .setDensity(density)
            .setFriction(o.friction)
            .setRestitution(o.bounce)
            .setContactSkin(fish ? 0 : SKIN)
            .setCollisionGroups(fish ? FISH : FOOD),
          b,
        );
    }
    this.bodies.set(b.handle, b);
    this.damping.set(b.handle, {
      linear: o.linearDamping,
      angular: o.angularDamping,
      still: 0,
      wait: LOOK,
      at: [...p, ...q],
      held: false,
      since: 0,
      free: fish,
      radius: fish ? 2.4 : Math.max(...shapes.map(reach)),
      corners: fish ? new Float32Array() : cornersOf(shapes[0]!),
    });
    return b.handle;
  }
  remove(id: number): void {
    const b = this.bodies.get(id);
    if (b) {
      const p = b.translation(),
        own = this.damping.get(id);
      if (own) this.loosen(p.x, p.y, p.z, own.radius, id, true);
      this.world.removeRigidBody(b);
      this.bodies.delete(id);
      this.damping.delete(id);
    }
  }
  private body(id: number): RAPIER.RigidBody {
    const b = this.bodies.get(id);
    if (!b) throw new Error(`no body ${id}`);
    return b;
  }

  read(id: number): State {
    const b = this.body(id),
      p = b.translation(),
      q = b.rotation(),
      v = b.linvel(),
      w = b.angvel();
    return {
      p: [p.x, p.y, p.z],
      q: [q.x, q.y, q.z, q.w],
      v: [v.x, v.y, v.z],
      w: [w.x, w.y, w.z],
      asleep: b.isSleeping() || !!this.damping.get(id)?.held,
    };
  }
  /** Whether a body may be held still once it has come to rest. */
  mayRest(id: number, yes: boolean): void {
    const own = this.damping.get(id);
    if (!own || own.free === !yes) return;
    own.free = !yes;
    own.still = 0;
    if (!yes) {
      this.letGo(id);
      this.damp(this.body(id), own, 0);
    }
  }
  mass(id: number): number {
    return this.body(id).mass();
  }
  setVelocity(id: number, v: Vec3, w: Vec3): void {
    const own = this.damping.get(id);
    if (own?.held) {
      if (Math.hypot(...v, ...w) < 1e-3) return;
      this.letGo(id);
    }
    if (own) own.since = 0;
    const b = this.body(id);
    b.setLinvel({ x: v[0], y: v[1], z: v[2] }, true);
    b.setAngvel({ x: w[0], y: w[1], z: w[2] }, true);
  }
  nudge(id: number, dv: Vec3, dw: Vec3 = [0, 0, 0]): void {
    const { v, w } = this.read(id);
    this.setVelocity(id, [v[0] + dv[0], v[1] + dv[1], v[2] + dv[2]], [w[0] + dw[0], w[1] + dw[1], w[2] + dw[2]]);
  }
  place(id: number, p: Vec3, q: Quat): void {
    this.letGo(id);
    const b = this.body(id);
    b.setTranslation({ x: p[0], y: p[1], z: p[2] }, true);
    b.setRotation({ x: q[0], y: q[1], z: q[2], w: q[3] }, true);
  }
  private down = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: -1 });
  /** Height of the highest thing at a spot: food, and if wanted the fish, the board, or things on the counter. */
  heightAt(x: number, y: number, { fish = true, room = true }: { fish?: boolean; room?: boolean } = {}): number {
    this.down.origin = { x, y, z: 14 };
    const hit = this.world.castRay(this.down, 20, true, undefined, groups(0xffff, 1 | (fish ? 2 : 0) | (room ? 8 : 0)));
    const z = hit ? 14 - hit.timeOfImpact : room ? COUNTER_Z : 0;
    return room && z < 0.001 && this.inGap(x, y) ? COUNTER_Z : z;
  }
  sleep(id: number): void {
    this.body(id).sleep();
  }
  /** Puts bodies down where they are known to come to rest, and holds them there as if they had just done so. */
  lay(list: { body: number; p: Vec3; q: Quat }[]): void {
    for (const { body, p, q } of list) {
      const b = this.body(body),
        own = this.damping.get(body)!;
      own.at = [...p, ...q];
      own.since = SETTLED;
      own.held = true;
      this.damp(b, own, 4);
      b.setBodyType(RAPIER.RigidBodyType.Fixed, false);
    }
    // the engine only finds things after a step, and that step still shifts what has just been fixed by a hair
    this.step();
    for (const { body, p, q } of list) {
      const b = this.body(body);
      b.setTranslation({ x: p[0], y: p[1], z: p[2] }, false);
      b.setRotation({ x: q[0], y: q[1], z: q[2], w: q[3] }, false);
    }
  }
  /** Moves one shape of a body, for the bending fish. */
  moveShape(id: number, i: number, p: Vec3, q: Quat): void {
    this.letGo(id);
    const c = this.body(id).collider(i);
    c.setTranslationWrtParent({ x: p[0], y: p[1], z: p[2] });
    c.setRotationWrtParent({ x: q[0], y: q[1], z: q[2], w: q[3] });
  }
  /** Keeps everything under a sane speed, so nothing can shoot through a wall. */
  limit(maxV: number, maxW: number): void {
    for (const b of this.bodies.values()) {
      if (b.isSleeping() || b.isFixed()) continue;
      const v = b.linvel(),
        s = Math.hypot(v.x, v.y, v.z),
        w = b.angvel(),
        t = Math.hypot(w.x, w.y, w.z);
      if (s > maxV) b.setLinvel({ x: (v.x * maxV) / s, y: (v.y * maxV) / s, z: (v.z * maxV) / s }, true);
      if (t > maxW) b.setAngvel({ x: (w.x * maxW) / t, y: (w.y * maxW) / t, z: (w.z * maxW) / t }, true);
    }
  }
  /**
   * Food that no longer gets anywhere loses the rest of its motion to friction, and is then held where it lies. Left to itself the engine keeps
   * pushing touching pieces apart and together, which shows as shivering. Held pieces are let go the moment anything moves, lands or is cut nearby.
   */
  private calm(): void {
    for (const [id, b] of this.bodies) {
      const own = this.damping.get(id);
      if (!own || own.held || b.isSleeping()) continue;
      const v = b.linvel(),
        fast = Math.hypot(v.x, v.y, v.z),
        p = b.translation();
      own.wait -= STEP;
      own.since += STEP;
      if (fast > 0.9 && own.since < 0.9) this.loosen(p.x, p.y, p.z, own.radius, id, false);
      if (own.free) continue;
      if (fast > 2.5) {
        own.wait = 0;
        this.damp(b, own, 0);
      }
      if (own.wait > 0) continue;
      own.wait = LOOK;
      const q = b.rotation(),
        a = own.at,
        went = Math.hypot(p.x - a[0]!, p.y - a[1]!, p.z - a[2]!),
        turned = 1 - Math.abs(q.x * a[3]! + q.y * a[4]! + q.z * a[5]! + q.w * a[6]!);
      if (went > 0.06) this.loosen(p.x, p.y, p.z, own.radius, id, false);
      own.at = [p.x, p.y, p.z, q.x, q.y, q.z, q.w];
      this.damp(b, own, went < 0.02 && turned < 0.0004 ? Math.min(4, own.still + 1) : 0); // 0.0004 is about 3 degrees
      if (own.still === 4 && fast < 0.6) {
        own.held = true;
        b.setLinvel(NONE, false);
        b.setAngvel(NONE, false);
        b.setBodyType(RAPIER.RigidBodyType.Fixed, false);
      }
    }
  }
  /** Something in the hand is pushing its way through: whatever is near it can move freely again. */
  stir(id: number): void {
    const p = this.body(id).translation(),
      own = this.damping.get(id)!;
    for (const [other, o] of this.damping)
      if (other !== id && !o.free && Math.hypot(o.at[0]! - p.x, o.at[1]! - p.y) < o.radius + own.radius + 0.06) {
        this.letGo(other);
        o.since = 0;
      }
  }
  private letGo(id: number): void {
    const own = this.damping.get(id);
    if (!own?.held) return;
    own.held = false;
    own.wait = LOOK;
    const b = this.body(id);
    b.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
    this.damp(b, own, 0);
  }
  /** Frees everything held within reach of a place, because what holds it up may be about to go. */
  private loosen(x: number, y: number, z: number, radius: number, but: number, gone: boolean): void {
    for (const [id, own] of this.damping)
      if (
        own.held &&
        id !== but &&
        Math.hypot(own.at[0]! - x, own.at[1]! - y, own.at[2]! - z) < own.radius + radius + 0.06
      ) {
        this.letGo(id);
        own.since = gone ? 0 : Math.min(own.since, 1.3);
      }
  }
  /** Extra friction for things that are calm, and for things that have been jostling each other for a while without a new knock. */
  private damp(b: RAPIER.RigidBody, own: Damping, still: number): void {
    own.still = still;
    const more = Math.max([0, 6, 25, 60, 60][still]!, own.free ? 0 : Math.min(45, Math.max(0, own.since - 0.8) * 30));
    b.setLinearDamping(own.linear + more);
    b.setAngularDamping(own.angular + more);
  }
  step(): void {
    this.calm();
    const was = this.tired();
    this.world.step();
    this.steady(was);
  }
  private tired(): Was[] {
    const out: Was[] = [];
    for (const [id, own] of this.damping)
      if (!own.held && !own.free && own.since > 0.8) {
        const b = this.body(id);
        if (!b.isSleeping()) out.push([b, own, b.translation(), b.rotation()]);
      }
    return out;
  }
  /** Overlapping things are moved apart by the engine without this showing up as speed, so friction cannot calm it. The longer ago the last real knock, the less they may shift in one step. Falling is always allowed, but not through the board. */
  private steady(was: Was[]): void {
    for (const [b, own, p, q] of was) {
      const most = Math.max(0.0012, 0.03 * Math.exp(-(own.since - 0.8) * 3.2)),
        now = b.translation(),
        r = b.rotation(),
        dx = now.x - p.x,
        dy = now.y - p.y,
        dz = now.z - p.z,
        went = Math.hypot(dx, dy, Math.max(0, dz)),
        k = went > most ? most / went : 1;
      const same = Math.abs(q.x * r.x + q.y * r.y + q.z * r.z + q.w * r.w),
        turned = 2 * Math.acos(Math.min(1, same)) * 0.5,
        t = turned > most ? most / turned : 1,
        sunk = own.corners.length && !this.gap && now.z < own.radius ? -0.03 - lowest(own.corners, r) - now.z : 0;
      if (k === 1 && t === 1 && sunk <= 0) continue;
      if (k < 1 || sunk > 0)
        b.setTranslation(
          {
            x: p.x + dx * k,
            y: p.y + dy * k,
            z: sunk > 0 ? Math.max(p.z, now.z) + Math.min(0.01, sunk) : p.z + (dz > 0 ? dz * k : dz),
          },
          false,
        );
      if (t < 1) {
        const s = q.x * r.x + q.y * r.y + q.z * r.z + q.w * r.w < 0 ? -t : t,
          x = q.x * (1 - t) + r.x * s,
          y = q.y * (1 - t) + r.y * s,
          z = q.z * (1 - t) + r.z * s,
          w = q.w * (1 - t) + r.w * s,
          l = Math.hypot(x, y, z, w);
        b.setRotation({ x: x / l, y: y / l, z: z / l, w: w / l }, false);
      }
    }
  }
  get awake(): number {
    let n = 0;
    for (const b of this.bodies.values()) if (!b.isSleeping() && !b.isFixed()) n++;
    return n;
  }
  get count(): number {
    return this.bodies.size;
  }
  free(): void {
    this.bodies.clear();
    this.world.free();
  }
}

type Was = [RAPIER.RigidBody, Damping, RAPIER.Vector, RAPIER.Rotation];
/** Points that mark out a shape, and how far the lowest of them hangs below its middle when turned. */
function cornersOf(s: Float32Array | Disc): Float32Array {
  if (s instanceof Float32Array) return s;
  const out: number[] = [],
    u = Math.abs(s.axis[2]) < 0.8 ? [-s.axis[1], s.axis[0], 0] : [0, s.axis[2], -s.axis[1]],
    l = Math.hypot(...u),
    a = u.map((v) => v / l) as Vec3,
    b: Vec3 = [
      s.axis[1] * a[2] - s.axis[2] * a[1],
      s.axis[2] * a[0] - s.axis[0] * a[2],
      s.axis[0] * a[1] - s.axis[1] * a[0],
    ];
  for (const h of [-s.half, s.half])
    for (let i = 0; i < 12; i++) {
      const c = Math.cos((i * Math.PI) / 6) * s.radius,
        d = Math.sin((i * Math.PI) / 6) * s.radius;
      for (let e = 0; e < 3; e++) out.push(s.middle[e]! + s.axis[e]! * h + a[e]! * c + b[e]! * d);
    }
  return new Float32Array(out);
}
function lowest(c: Float32Array, q: RAPIER.Rotation): number {
  const x = 2 * (q.x * q.z - q.w * q.y),
    y = 2 * (q.y * q.z + q.w * q.x),
    z = 1 - 2 * (q.x * q.x + q.y * q.y);
  let m = 0;
  for (let i = 0; i < c.length; i += 3) m = Math.min(m, c[i]! * x + c[i + 1]! * y + c[i + 2]! * z);
  return m;
}
/** How often a body is checked for getting anywhere, in seconds. */
const LOOK = 0.12,
  /** and how long ago food that was laid down counts as having been knocked */
  SETTLED = 0.75,
  NONE = { x: 0, y: 0, z: 0 };
const reach = (s: Float32Array | Disc): number => {
  if (!(s instanceof Float32Array)) return Math.hypot(...s.middle) + Math.hypot(s.radius, s.half);
  let r = 0;
  for (let i = 0; i < s.length; i += 3) r = Math.max(r, Math.hypot(s[i]!, s[i + 1]!, s[i + 2]!));
  return r;
};
/** Things meet this far apart, too little to see. It keeps them from ever quite touching, where contacts are least steady. */
const SKIN = 0.012;
function boxesOf({ middle, axis, half, radius }: Disc): RAPIER.ColliderDesc[] {
  const lie = turnTo([0, 1, 0], axis);
  return [0, 1].map((k) => {
    const a = (k * Math.PI) / 8 /* half of 45 degrees */,
      q = qmul(lie, [0, Math.sin(a), 0, Math.cos(a)]);
    return RAPIER.ColliderDesc.cuboid(radius * 0.72, half, radius * 0.72)
      .setTranslation(...middle)
      .setRotation({ x: q[0], y: q[1], z: q[2], w: q[3] });
  });
}
function boxAround(s: Float32Array): RAPIER.ColliderDesc {
  const lo = [Infinity, Infinity, Infinity],
    hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < s.length; i++) {
    const k = i % 3;
    lo[k] = Math.min(lo[k]!, s[i]!);
    hi[k] = Math.max(hi[k]!, s[i]!);
  }
  const h = (k: number): number => Math.max(0.01, (hi[k]! - lo[k]!) / 2),
    m = (k: number): number => (hi[k]! + lo[k]!) / 2;
  return RAPIER.ColliderDesc.cuboid(h(0), h(1), h(2)).setTranslation(m(0), m(1), m(2));
}
