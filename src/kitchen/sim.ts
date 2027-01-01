import { Wearing, sideOf, type Crack, type Wear } from './board';
import { BOARD, COUNTER_Z, CUT, STEP, type LayoutId } from './config';
import {
  bestYaw,
  crossed,
  cutPiece,
  hullOf,
  normalAt,
  planeThrough,
  settle,
  reachAcross,
  underEdge,
  type Cut,
  type Part,
  type Piece,
} from './cut/pieces';
import { girthOf } from './cut/face';
import { outline } from './cut/slice';
import { massOf, mayHit, rayHit, spanOf, translate, type Solid } from './cut/solid';
import type { SimEvent } from './events';
import { Fish } from './fish/fish';
import { INGREDIENTS } from './ingredients/registry';
import type { FoodId, IngredientProfile } from './ingredients/types';
import { HELD, chopGrip, type Grip, type Strokes } from './knife/chop';
import { EDGE, liftToClear, tiltToClear, type HeightAt } from './knife/shape';
import { add, axisAngle, conj, cross, dot, mul, qmul, rotate, smooth, sub, RAD, type Plane, type Vec3 } from './math';
import type { Models } from './models';
import { Physics } from './physics/world';
import { Random } from './random';
import SETTLED from './settled.json';
import { Heat, arrival, type Thump } from './thump/heat';

export type Hit =
  { on: 'food'; piece: Piece; at: Vec3 } | { on: 'fish'; at: Vec3 } | { on: 'board' | 'counter'; at: Vec3 };
interface Chop extends Strokes {
  hit: Hit;
  at: Vec3;
  walk: number;
  planes: (Plane | null)[];
  heat: number;
  split: number;
  done: number;
  parted: boolean[];
  open: boolean;
  fresh: Set<number>;
  at0: number;
  /** the food being cut, or the fish's own profile when it is caught */
  food: IngredientProfile | null;
  /** the one food this cut is about: the only one whose window it can open */
  main: IngredientProfile | null;
  /** the knife keeps coming, so the fish leaps */
  wild: boolean;
  /** angle chosen by the player, if any */
  turned: boolean;
  /** the fish got out of the way of this one */
  dodged: boolean;
  caught: boolean;
}
/** For every layout the pieces of whole food: place and turn. */
type Settled = Record<LayoutId, number[][]>;
interface Request {
  hit: Hit;
  lead: number;
  open: boolean;
  yaw?: number;
}
/** What one cut would do: the food (or fish) it is about, and every piece the edge goes into. */
interface Aim {
  main: Piece | null;
  fish: boolean;
  plane: Plane;
  cut: Piece[];
}

/** The whole kitchen without pictures or sound: food, fish, knife timing and thump. Runs the same in a browser and in a test. */
export class Kitchen {
  readonly pieces = new Map<number, Piece>();
  fish: Fish | null = null;
  time = 0;
  readonly waves: Thump[] = [];
  readonly events: SimEvent[] = [];
  chop: Chop | null = null;
  /** foods whose window has already been offered */
  readonly opened = new Set<FoodId>();
  readonly cuts = new Map<FoodId, number>();
  freeze: (seconds: number) => void = () => {};
  still = false;
  forceCatch: boolean | null = null;
  private physics: Physics;
  private rng: Random;
  private queue: Request[] = [];
  private heat = new Heat();
  private nextId = 1;
  private pendingOpen: { food: IngredientProfile; at: number } | null = null;
  private lastContact = -9;
  /** crumbs on their way out, for the picture only */
  readonly swept = new Map<number, Piece>();
  private wear: Wearing;
  /** the crack, once the board has been broken in two */
  broken: Crack | null = null;
  private falling = 0;
  private readonly above: HeightAt = (x, y) => this.physics.heightAt(x, y);
  private readonly foodAbove: HeightAt = (x, y) => this.physics.heightAt(x, y, { fish: false });
  /** the side still being cut, held still by the other hand until the last stroke is through */
  private pins = new Map<number, { p: Vec3; q: Piece['q'] }>();

  constructor(
    private models: Models,
    public layout: LayoutId,
    seed: number,
    /** where whole food lies once it has settled, or null to find out */
    private settled: Settled | null = SETTLED,
  ) {
    this.rng = new Random(seed);
    this.physics = new Physics(layout);
    this.wear = new Wearing(layout);
    this.stock();
  }

  // ---------------------------------------------------------------- setting out food
  private stock(): void {
    for (const f of INGREDIENTS) {
      if (f.id === 'fish') {
        this.settleFood();
        this.fish = new Fish(
          this.physics,
          this.rng,
          f,
          this.models.fish!.map((s) => ({ ...s, inside: this.insideOf(f, s) })),
          this.layout,
        );
        continue;
      }
      for (const m of f.models) this.addWhole(f, this.models[m]!);
    }
  }
  /** Lets everything find its balance before anyone sees it, so nothing shifts when the first knock wakes it. */
  private settleFood(): void {
    const known = this.settled?.[this.layout],
      list = [...this.pieces.values()];
    if (known?.length === list.length) {
      list.forEach((p, i) => {
        const [x, y, z, a, b, c, d] = known[i]!;
        p.p = p.p0 = [x!, y!, z!];
        p.q = p.q0 = [a!, b!, c!, d!];
      });
      this.physics.lay(list);
      return;
    }
    for (let i = 0; i < 600; i++) this.physics.step(); // long enough for even the eggplant to stop rolling
    for (const p of this.pieces.values()) {
      const r = this.physics.read(p.body);
      p.p = p.p0 = r.p;
      p.q = p.q0 = r.q;
      this.physics.sleep(p.body);
    }
  }
  private insideOf(f: IngredientProfile, s: Solid): string {
    return f.inside.of.includes(s.mats[0]!) ? f.inside.material : s.mats[0]!;
  }
  private addWhole(f: IngredientProfile, parts: Solid[]): void {
    const at = f.place[this.layout],
      girths = parts.map((s) => girthOf(s, f.inside.core)),
      scaled = parts.map((s): Solid => ({ ...s, pos: s.pos.map((v) => v * at.scale), inside: this.insideOf(f, s) }));
    const part = settle(
        scaled,
        parts.map((_, i) => i),
        [0, 0, 0],
      )!,
      q = axisAngle([0, 0, 1], at.rot * RAD),
      p = add([at.x, at.y, 0], rotate(q, part.origin));
    const [a, b] = spanOf(part.solids.slice(0, 1), [1, 0, 0]);
    // leaves are too soft to push things: only the firm part of a bundle collides while it is whole
    const hull = f.cut.joint === null ? part.hull : hullOf(part.solids.slice(0, 1));
    const foot = f.body.foot ?? 0;
    this.addPiece(
      { food: f, scale: at.scale, girths, whole: true, length: b - a },
      { ...part, hull: foot ? withFoot(hull, foot) : hull },
      [p[0], p[1], p[2] - foot],
      q,
      [0, 0, 0],
      [0, 0, 0],
    );
  }
  private addPiece(
    k: Pick<Piece, 'food' | 'scale' | 'girths' | 'whole' | 'length'>,
    part: Part,
    p: Vec3,
    q: Piece['q'],
    v: Vec3,
    w: Vec3,
  ): Piece {
    const b = k.food.body,
      small = part.radius < 0.4,
      soft = part.part.every((i) => i > 0) && k.food.cut.joint !== null;
    const hull = soft ? part.hull.map((c) => c * 0.72) : part.hull;
    const body = this.physics.add([!soft && part.disc ? part.disc : hull], p, q, {
      density: b.density,
      friction: b.grip,
      bounce: b.bounce,
      linearDamping: small ? 0.9 : 0.45,
      angularDamping: b.spinLoss * (part.radius > 0.7 && part.thickness > part.radius ? 3 : 1),
    }); // big round ends would roll across the board
    this.physics.setVelocity(body, v, w);
    const piece: Piece = {
      ...k,
      id: this.nextId++,
      origin: part.origin,
      solids: part.solids,
      part: part.part,
      hull: part.hull,
      body,
      radius: part.radius,
      height: 0,
      born: this.time,
      p,
      q,
      p0: p,
      q0: q,
    };
    this.pieces.set(piece.id, piece);
    return piece;
  }
  /** Fresh food, clean slate. */
  reset(): void {
    for (const p of this.pieces.values()) this.physics.remove(p.body);
    if (this.fish) this.physics.remove(this.fish.body);
    this.angles.clear();
    this.angle = HELD.yaw;
    this.carried = null;
    this.pieces.clear();
    this.fish = null;
    this.cuts.clear();
    this.queue = [];
    this.chop = null;
    this.pendingOpen = null;
    this.waves.length = 0;
    this.heat.reset();
    this.swept.clear();
    this.pins.clear();
    this.wear = new Wearing(this.layout);
    this.room = 1;
    if (this.broken) {
      this.broken = null;
      this.physics.mend();
    }
    this.stock();
    this.events.push({ type: 'reset' });
  }
  /** The things beside the board move outward on a wide screen. */
  moveProps(by: number): void {
    this.physics.spread(by);
  }
  /** Same food state on the other board shape. */
  relayout(layout: LayoutId): void {
    if (layout === this.layout) return;
    const from = this.layout,
      keep = [...this.pieces.values()],
      fish = this.fish,
      cut = new Map(this.cuts),
      opened = new Set(this.opened);
    for (const [id, yaw] of this.angles) {
      const f = INGREDIENTS.find((i) => i.id === id)!;
      this.angles.set(id, yaw + f.place[layout].rot - f.place[from].rot);
    }
    this.carried = null;
    this.physics.free();
    this.physics = new Physics(layout);
    this.layout = layout;
    this.pieces.clear();
    this.fish = null;
    this.queue = [];
    this.chop = null;
    this.pins.clear();
    this.swept.clear();
    this.wear = new Wearing(layout);
    this.broken = null; // a board of the other shape is a new board
    for (const p of keep) {
      const a = p.food.place[from],
        b = p.food.place[layout],
        k = b.scale / a.scale,
        turn = axisAngle([0, 0, 1], (b.rot - a.rot) * RAD),
        at = rotate(turn, mul(sub(p.p, [a.x, a.y, 0]), k));
      const q = qmul(turn, p.q),
        part: Part = {
          solids: p.solids.map((s) => ({ ...s, pos: s.pos.map((v) => v * k) })),
          part: p.part,
          origin: mul(p.origin, k),
          hull: p.hull.map((v) => v * k),
          radius: p.radius * k,
          volume: 0,
          thickness: 0,
        };
      const [w, h] = BOARD[layout].map((v) => v / 2 - 0.4) as [number, number],
        lim = (v: number, m: number): number => Math.max(-m, Math.min(m, v));
      const n = this.addPiece(
        { food: p.food, scale: b.scale, girths: p.girths, whole: p.whole, length: p.length * k },
        part,
        [lim(b.x + at[0], w), lim(b.y + at[1], h), Math.max(0.02, at[2])],
        q,
        [0, 0, 0],
        [0, 0, 0],
      );
      if (p.whole) this.physics.sleep(n.body);
    }
    if (fish) {
      const f = INGREDIENTS.find((i) => i.id === 'fish')!;
      this.fish = new Fish(this.physics, this.rng, f, fish.rest, layout);
    }
    cut.forEach((v, k) => this.cuts.set(k, v));
    opened.forEach((v) => this.opened.add(v));
  }

  // ---------------------------------------------------------------- aiming
  /** What is under a ray from the eye. */
  pick(o: Vec3, d: Vec3): Hit {
    let best = Infinity,
      hit: Hit | null = null;
    for (const p of this.pieces.values()) {
      const to = sub(p.p, o),
        mid = dot(to, d);
      if (Math.hypot(...sub(to, mul(d, mid))) > p.radius + this.reachOf(p)) continue;
      const inv = conj(p.q),
        lo = rotate(inv, sub(o, p.p)),
        ld = rotate(inv, d);
      for (const s of p.solids) {
        if (!mayHit(s, lo, ld)) continue;
        const t = rayHit(s, lo, ld);
        if (t < best) {
          best = t;
          hit = { on: 'food', piece: p, at: add(o, mul(d, t)) };
        }
      }
    }
    if (this.fish) {
      const f = this.fish,
        inv = conj(f.q),
        lo = rotate(inv, sub(o, f.p)),
        ld = rotate(inv, d);
      if (f.skin.near(f.pose, lo, ld)) {
        f.skin.update(f.pose);
        for (const s of f.skin.solids) {
          const t = rayHit(s, lo, ld);
          if (t < best) {
            best = t;
            hit = { on: 'fish', at: add(o, mul(d, t)) };
          }
        }
      }
    }
    if (hit) return hit;
    const at = add(o, mul(d, -o[2] / d[2])),
      [w, h] = BOARD[this.layout];
    return { on: Math.abs(at[0]) < w / 2 - 0.05 && Math.abs(at[1]) < h / 2 - 0.05 ? 'board' : 'counter', at };
  }
  private reachOf(p: Piece): number {
    return p.whole ? p.radius * 0.4 : 0.05;
  }

  /** Blade angle for a place: across the food there, or as the hand holds it. */
  yawFor(hit: Hit): number {
    if (hit.on === 'food') {
      return (this.angle = this.angles.get(hit.piece.food.id) ?? bestYaw(hit.piece));
    }
    // over bare board it stays as it was; only going to another food turns it
    return hit.on === 'fish' ? (this.angle = HELD.yaw) : this.angle;
  }
  /** Where the edge would pass through food, as short lines lying on it. */
  preview(hit: Hit, yaw = this.yawFor(hit)): { plane: Plane; lines: [Vec3, Vec3][] } | null {
    const { plane, cut } = this.aim(hit, normalAt(yaw)),
      lines: [Vec3, Vec3][] = [];
    for (const p of cut) {
      const local = rotate(conj(p.q), plane.n),
        d = plane.d - dot(plane.n, p.p);
      for (const s of p.solids)
        for (const [a, b] of outline(s, { n: local, d }))
          lines.push([add(p.p, rotate(p.q, a)), add(p.p, rotate(p.q, b))]);
    }
    return lines.length ? { plane, lines } : null;
  }
  /** Every piece the edge goes into. What was clicked on always counts; food this cut is not about only when it lies well under the blade. */
  private met(
    plane: Plane,
    at: Vec3,
    clicked: Piece | null,
    main: IngredientProfile | null,
    skip?: Set<number>,
  ): Piece[] {
    return [...this.pieces.values()].filter(
      (p) => !skip?.has(p.id) && (p === clicked || crossed(p, plane, at, p.food !== main) > 0),
    );
  }
  /** Decides what a cut here is about: the food or fish with the most of itself under the blade, with a good deal of weight on what was clicked. `sure` means the click decides. */
  private aim(hit: Hit, n: Vec3, sure = false): Aim {
    const line: Plane = { n, d: dot(n, hit.at) },
      clicked = hit.on === 'food' ? hit.piece : null,
      score = new Map<FoodId, { by: number; piece: Piece; near: number }>();
    for (const p of this.pieces.values()) {
      const share = crossed(p, line, hit.at),
        by = share && share + 0.12 * Math.min(2, p.radius) + (p.food === clicked?.food ? 0.55 : 0),
        near = p === clicked ? -1 : Math.hypot(p.p[0] - hit.at[0], p.p[1] - hit.at[1]);
      if (!share && p !== clicked) continue;
      const had = score.get(p.food.id);
      score.set(p.food.id, {
        by: Math.max(by, had?.by ?? 0, p === clicked ? 0.7 : 0),
        ...(had && had.near < near ? { piece: had.piece, near: had.near } : { piece: p, near }),
      });
    }
    const best = [...score.values()].sort((a, b) => b.by - a.by)[0],
      f = this.fish,
      body = f && f.state !== 'caught' ? f.across({ at: hit.at, n }) : null,
      fishy = (body ? Math.min(1, body.under / body.long) + 0.24 : 0) + (hit.on === 'fish' ? 0.55 : 0),
      fish = (hit.on === 'fish' && sure) || (!sure && fishy > 0.3 && fishy >= (best?.by ?? 0));
    const main = sure && clicked ? clicked : fish ? null : (best?.piece ?? null),
      plane = (main && main === clicked && planeThrough(main, n, hit.at)) || line,
      solid = main && main === clicked && plane !== line ? main : null;
    return { main, fish, plane, cut: this.met(plane, hit.at, solid, main?.food ?? null) };
  }
  /** How high food stands at a place; the board itself is 0. */
  foodAt(x: number, y: number): number {
    return this.physics.heightAt(x, y, { fish: false, room: false });
  }
  /** How high the hand must hold the knife here so that it passes over everything below. */
  clearance(g: Grip, x: number, y: number): number {
    return liftToClear(g, x, y, this.above, 0.14);
  }

  // ---------------------------------------------------------------- cutting
  /** A press of the button. Extra presses while the knife is busy: one is remembered, or a few on the fish. */
  press(
    hit: Hit,
    { lead = CUT.contact, open = false, yaw }: { lead?: number; open?: boolean; yaw?: number | undefined } = {},
  ): void {
    const c = this.chop,
      busy = c && this.time < c.hits[c.hits.length - 1]! + 0.03,
      next: Request = { hit, lead, open, ...(yaw === undefined ? {} : { yaw }) };
    if (!busy) this.begin(next);
    else if (hit.on === 'fish') {
      if (this.queue.length < 4) this.queue.push(next);
    } else this.queue = [next];
  }
  cancelOpen(): void {
    this.pendingOpen = null;
  }

  // ---------------------------------------------------------------- moving food by hand
  private carried: {
    list: { piece: Piece; q: Piece['q']; off: Vec3; home: Vec3 }[];
    from: Vec3;
    x: number;
    y: number;
    z: number;
    room: [number, number, number, number];
  } | null = null;
  /** The food in the hand. */
  get inHand(): Piece | null {
    return this.carried?.list[0]?.piece ?? null;
  }
  /** Picks a piece up at a point on it; an uncut bunch comes along as a whole. Not while the knife is in it. */
  grab(piece: Piece, at: Vec3): boolean {
    const c = this.chop;
    if (this.carried || !this.pieces.has(piece.id) || (c && this.time < c.hits[c.hits.length - 1]! + 0.05))
      return false;
    this.chop = null;
    this.queue = [];
    this.pins.clear();
    const list = [piece, ...(piece.whole ? this.piecesOf(piece.food.id).filter((p) => p !== piece && p.whole) : [])],
      room: [number, number, number, number] = [Infinity, -Infinity, Infinity, -Infinity],
      p0 = piece.p;
    for (const p of list) {
      this.physics.mayRest(p.body, false);
      for (const s of p.solids)
        for (let i = 0; i < s.pos.length; i += 3) {
          const [x, y] = add(p.p, rotate(p.q, [s.pos[i]!, s.pos[i + 1]!, s.pos[i + 2]!]));
          room[0] = Math.min(room[0], x - p0[0]);
          room[1] = Math.max(room[1], x - p0[0]);
          room[2] = Math.min(room[2], y - p0[1]);
          room[3] = Math.max(room[3], y - p0[1]);
        }
    }
    this.carried = {
      list: list.map((p) => ({ piece: p, q: p.q, off: sub(p.p, p0), home: p.p })),
      from: sub(p0, at),
      x: p0[0],
      y: p0[1],
      z: p0[2] + CARRY.lift,
      room,
    };
    return true;
  }
  /** How high the point that was grabbed is now held. */
  get handHeight(): number {
    const c = this.carried;
    return c ? c.z - c.from[2] : 0;
  }
  /** Where the grabbed point should be. The food follows as fast as a hand would and stays on the board as a whole. */
  carry(x: number, y: number): void {
    const c = this.carried;
    if (!c) return;
    const [w, h] = BOARD[this.layout],
      [a, b, d, e] = c.room,
      lim = (v: number, lo: number, hi: number, m: number): number =>
        hi - lo > 2 * m ? -(lo + hi) / 2 : Math.max(-m - lo, Math.min(m - hi, v));
    c.x = lim(x + c.from[0], a, b, w / 2 - 0.08);
    c.y = lim(y + c.from[1], d, e, h / 2 - 0.08);
  }
  /** Lets the food go. With `back` it lies exactly as before it was picked up, for a slow click that was meant as a cut. */
  letGo(back = false): void {
    const c = this.carried;
    if (!c) return;
    this.carried = null;
    if (back) {
      for (const { piece: p, q, home } of c.list)
        if (this.pieces.has(p.id)) {
          this.physics.place(p.body, home, q);
          this.physics.setVelocity(p.body, [0, 0, 0], [0, 0, 0]);
          this.physics.mayRest(p.body, true);
          p.p = p.p0 = home;
          p.q = p.q0 = q;
        }
      return;
    }
    for (const {
      piece: { id, body },
    } of c.list)
      if (this.pieces.has(id)) {
        const { v } = this.physics.read(body),
          k = Math.min(0.5, CARRY.toss / Math.max(0.01, Math.hypot(v[0], v[1])));
        this.physics.setVelocity(body, [v[0] * k, v[1] * k, 0], [0, 0, 0]);
        this.physics.mayRest(body, true);
      }
  }
  private hold(): void {
    const c = this.carried;
    if (!c) return;
    if (c.list.some((l) => !this.pieces.has(l.piece.id))) {
      this.letGo();
      return;
    }
    // food in the way is pushed aside; where it won't go, the hand lifts what it holds over it
    const lead = this.physics.read(c.list[0]!.piece.body).p,
      lag = Math.hypot(c.x - lead[0], c.y - lead[1]),
      z = c.z + Math.max(0, Math.min(CARRY.over, (lag - 0.35) * 0.9));
    for (const {
      piece: { body },
      q,
      off,
    } of c.list) {
      const s = this.physics.read(body),
        go = mul(sub([c.x + off[0], c.y + off[1], z + off[2]], s.p), CARRY.pull),
        fast = Math.hypot(...go),
        turn = qmul(q, conj(s.q)),
        k = (turn[3] < 0 ? -2 : 2) * 10;
      this.physics.setVelocity(body, mul(go, Math.min(1, CARRY.fastest / Math.max(0.01, fast))), [
        turn[0] * k,
        turn[1] * k,
        turn[2] * k,
      ]);
      if (lag > 0.1) this.physics.stir(body);
    }
  }

  /** Decides everything about a stroke at the click: what the whole knife will meet, how it moves, and when. */
  private begin({ hit, lead: calm, open, yaw: chosen }: Request): void {
    // things may have moved or been cut since the press was stored
    if ((hit.on === 'food' && !this.pieces.has(hit.piece.id)) || (hit.on === 'fish' && !this.fish))
      hit = this.pick([hit.at[0], hit.at[1], 30], [0, 0, -1]);
    const quick = this.time - this.lastContact < 0.34,
      start = this.time,
      yaw = chosen ?? this.yawFor(hit),
      n = normalAt(yaw),
      R = this.rng;
    // the edge runs well past the click on both sides, but a cut is about one thing only
    const line: Plane = { n, d: dot(n, hit.at) },
      aim = this.aim(hit, n, open);
    let plane = aim.cut.length ? aim.plane : null;
    const main =
        aim.cut.find((p) => p === aim.main) ?? aim.cut.find((p) => p.food === aim.main?.food) ?? aim.cut[0] ?? null,
      about = plane && aim.main ? main!.food : null;
    const at = plane ? add(hit.at, mul(n, plane.d - dot(n, hit.at))) : hit.at;
    // the fish only minds the blade
    const fish = this.fish,
      lead = quick ? 0.115 : calm,
      touched = !!fish && fish.state !== 'caught' && fish.under({ at, n }, lead),
      caught =
        touched &&
        (aim.fish || !plane) &&
        this.onBoard(fish.p, 0.9) &&
        fish.p[2] < 1.3 &&
        fish.crossed({ at, n }) &&
        (this.forceCatch ?? fish.tryCatch());
    const contact = Math.max(start + lead, this.lastContact + CUT.quick),
      heat = this.heat.hit(start),
      hits = [contact],
      planes: (Plane | null)[] = [caught ? null : plane];
    let walk = 0,
      food = plane && main ? main.food : null;
    if (about && !this.angles.has(about.id)) this.angles.set(about.id, yaw);
    if (caught) {
      food = fish.profile;
      fish.surrender();
      hit = { on: 'fish', at };
      plane = null;
    } else if (plane && main) {
      hit = { on: 'food', piece: main, at };
      // only the very first cut of a food is a run of strokes; after that one click is one slice
      const plan = !about || this.cuts.get(main.food.id) ? { walk: 0, more: 0 } : this.plan(main, plane, n, main.food);
      walk = plan.walk;
      for (let i = 1; i <= plan.more; i++) {
        hits.push(contact + i * main.food.cut.gap * R.range(0.93, 1.07));
        planes.push({ n, d: plane.d + walk * i * main.food.cut.step * main.scale });
      }
    }
    // where nothing is cut, the edge stops on whatever is highest under it
    const floor = plane || caught ? 0 : this.tallest(line, at),
      on =
        hit.on === 'food' || (hit.on === 'fish' && caught)
          ? hit.on
          : touched
            ? 'fish'
            : floor < -0.3
              ? 'counter'
              : 'board';
    if (on === 'counter' || on === 'board') hit = { on, at };
    const upright = this.upright(walk, plane, hit),
      tilt = tiltToClear(
        { yaw, roll: 60 + upright, pitch: 5, lift: floor + 0.015, push: 0 },
        at[0],
        at[1],
        touched ? this.foodAbove : this.above,
      );
    const swing: Chop = {
      from: this.grip(),
      start,
      hits,
      ...this.timing(hits, planes, at, food, heat, start, caught),
      yaw,
      turned: chosen !== undefined,
      upright,
      tilt,
      floor,
      hit,
      at,
      at0: contact,
      walk,
      planes,
      heat,
      split: 0,
      done: 0,
      parted: [],
      open,
      fresh: new Set(),
      food,
      main: caught ? food : about,
      wild: heat > 0.12,
      dodged: false,
      caught,
    };
    this.chop = swing;
    if (touched && !caught) this.flee(swing);
    this.events.push({
      type: 'swing',
      on,
      food: food?.id ?? (hit.on === 'food' ? hit.piece.food.id : null),
      cuts: !!plane,
      dodged: touched && !caught,
      enters: swing.enter.map((h) => h - start),
      hits: hits.map((h) => h - start),
      x: at[0],
      heat,
      size: plane && main ? Math.min(1, (2 * main.radius) / Math.max(0.1, main.length)) : 1,
    });
  }
  /** The fish reacts at the click itself, so the knife never has to wait for it. */
  private flee(c: Chop): void {
    c.dodged = true;
    this.fish!.dodge(this.time, { at: c.at, n: normalAt(c.yaw) }, c.at0, this.foodAbove, c.wild);
    this.events.push({ type: 'dodge' });
  }
  private onBoard(p: Vec3, inside = 0): boolean {
    const [w, h] = BOARD[this.layout];
    return Math.abs(p[0]) < w / 2 - inside && Math.abs(p[1]) < h / 2 - inside;
  }
  /** Highest point along the edge when it is laid down here, the fish aside. */
  private tallest({ n, d }: Plane, at: Vec3): number {
    const c = add(at, mul(n, d - dot(n, at)));
    let top: number = COUNTER_Z;
    for (let i = 0; i <= 16; i++) {
      const a = EDGE[0] + ((EDGE[1] - EDGE[0]) * i) / 16;
      top = Math.max(top, this.physics.heightAt(c[0] - n[1] * a, c[1] + n[0] * a, { fish: false }));
    }
    return top;
  }
  /** When the edge meets the food on each stroke, and how high the food stands there. */
  private timing(
    hits: number[],
    planes: (Plane | null)[],
    at: Vec3,
    food: IngredientProfile | null,
    heat: number,
    start: number,
    caught = false,
  ): Pick<Strokes, 'enter' | 'top' | 'vary'> {
    const top = planes.map((p) => (caught ? 0.95 : p ? Math.max(0.12, this.tallest(p, at)) : 0));
    return {
      top,
      vary: hits.map(() => this.rng.range(-1, 1)),
      enter: hits.map((h, i) => {
        if (!top[i] || !food) return h;
        const room = i ? (h - hits[i - 1]!) * 0.4 : h - start - 0.05,
          share = Math.min(1, Math.max(0.45, top[i]!)) * (heat > 0.3 ? 0.6 : 1);
        return h - Math.max(0.004, Math.min(food.cut.through * share, room));
      }),
    };
  }
  /** The blade leans over the side that falls away. Where that is the held side, it stands almost straight instead. */
  private upright(walk: number, plane: Plane | null, hit: Hit): number {
    return hit.on !== 'food' || !plane ? 0 : walk > 0 ? 24 : walk < 0 ? 9 : 17;
  }
  /** How many further strokes follow the first, and in which direction. */
  private plan(piece: Piece, plane: Plane, n: Vec3, f: IngredientProfile): { walk: number; more: number } {
    if (!piece.whole || f.cut.strokes < 2) return { walk: 0, more: 0 };
    const local = rotate(conj(piece.q), n),
      [a, b] = spanOf(piece.solids.slice(0, 1), local),
      base = dot(n, piece.p),
      below = plane.d - (base + a),
      above = base + b - plane.d,
      step = f.cut.step * piece.scale;
    const axis = f.cut.axis,
      want = axis ? f.cut.toward * Math.sign(dot(local, axis)) : below > (a - b) * -0.36 ? -1 : 1,
      space = (s: number): number => (s > 0 ? above : below),
      fits = (s: 1 | -1): number =>
        Math.max(
          0,
          Math.min(f.cut.strokes - 1, Math.floor((space(s) - Math.max(step * 1.6, piece.length * 0.18)) / step)),
        );
    // work toward the usual end, unless the click left too little room there for a proper run
    const usual: 1 | -1 = want ? (want > 0 ? 1 : -1) : above > below ? 1 : -1,
      other: 1 | -1 = usual > 0 ? -1 : 1,
      walk = fits(usual) >= Math.min(3, f.cut.strokes - 1) || fits(usual) >= fits(other) ? usual : other;
    return { walk, more: fits(walk) };
  }

  /** the angle each food was first cut at; it is kept for all its pieces */
  private angles = new Map<FoodId, number>();
  private angle = HELD.yaw;
  private rest: Grip = HELD;
  /** The page's pointer decides the relaxed grip; the chop takes over from there. */
  setRest(g: Grip): void {
    this.rest = g;
  }
  grip(): Grip {
    if (this.chop) {
      const g = chopGrip(this.chop, this.time, this.rest, this.heatNow() > 0.2 ? 0.11 : CUT.recover);
      if (g) return g;
    }
    return this.rest;
  }
  private heatNow(): number {
    return this.chop?.heat ?? 0;
  }
  get chopping(): boolean {
    return !!this.chop;
  }
  /** Where the edge should be while the knife is cutting, and how much that overrules the pointer (0 to 1). */
  blade(): { x: number; y: number; hold: number } | null {
    const c = this.chop;
    if (!c) return null;
    const { hits } = c,
      last = hits[hits.length - 1]!,
      n = normalAt(c.yaw);
    let at = 0;
    for (let i = 0; i < hits.length - 1; i++)
      if (this.time > hits[i]!) {
        const a = hits[i]!,
          b = c.enter[i + 1]!;
        at = i + smooth(this.time, a + (b - a) * 0.2, b - (b - a) * 0.12);
      }
    const slide = c.planes.length > 1 && c.planes[0] && c.planes[1] ? (c.planes[1].d - c.planes[0].d) * at : 0;
    const hold =
      this.time < c.at0
        ? smooth(this.time, c.start, c.enter[0]! - 0.02)
        : 1 - smooth(this.time, last + 0.05, last + 0.05 + (c.heat > 0.2 ? 0.1 : CUT.recover));
    return { x: c.at[0] + n[0] * slide, y: c.at[1] + n[1] * slide, hold };
  }

  /** The edge meets the food: it parts here, before the blade reaches the board. */
  private enter(c: Chop, i: number): void {
    const n = normalAt(c.yaw),
      f = c.food;
    if (c.caught && c.hit.on === 'fish') {
      this.land(c);
      this.events.push({ type: 'caught' });
    }
    const plane = c.planes[i] ?? null;
    if (!plane) return;
    const at = add(c.at, mul(normalAt(c.yaw), plane.d - dot(normalAt(c.yaw), c.at)));
    c.parted[i] = this.divide(c, i, plane, at);
    if (i === 0 && c.parted[0]) this.freeze(f!.cut.freeze * (c.heat > 0.3 ? 0.3 : 1));
    if (i === c.hits.length - 1 && c.walk) this.release(c, n);
  }
  /** The edge meets the board. */
  private stroke(c: Chop, i: number): void {
    const plane = c.planes[i] ?? null,
      n = normalAt(c.yaw),
      at = plane ? add(c.at, mul(n, plane.d - dot(n, c.at))) : c.at,
      f = c.food,
      done = c.parted[i] ?? false;
    this.lastContact = this.time;
    if (i === 0) this.waves.push({ t: this.time, x: at[0], y: at[1], power: 0.3 + 0.7 * c.heat, heat: c.heat });
    else this.waves.push({ t: this.time, x: at[0], y: at[1], power: 0.14, heat: 0 });
    if (this.waves.length > 12) this.waves.shift();
    const say = (on: 'food' | 'board' | 'counter' | 'tap'): void => {
      this.events.push({
        type: 'contact',
        on,
        food: on === 'board' || on === 'counter' ? null : (f?.id ?? null),
        x: at[0],
        y: at[1],
        yaw: c.yaw,
        stroke: i,
        heat: c.heat,
        delay: 0,
      });
    };
    if (i === 0) this.brush(c, at);
    if (c.hit.on !== 'food') {
      const on = c.floor < -0.3 ? 'counter' : c.floor > 0.05 ? 'tap' : 'board';
      say(on);
      if (on === 'board') this.strain(at, c.yaw);
      return;
    }
    if (!done && i > 0) return;
    say(done ? 'food' : 'tap');
    if (!done) {
      const p = this.pieces.get(c.hit.piece.id);
      if (p)
        this.physics.nudge(
          p.body,
          [this.rng.range(-0.8, 0.8), this.rng.range(-0.8, 0.8), 2.4],
          [this.rng.range(-3, 3), this.rng.range(-3, 3), 0],
        );
    }
  }

  /** Every blow on bare board counts. Enough of them on one spot, and the board breaks. */
  private strain(at: Vec3, yaw: number): void {
    if (this.broken || !this.onBoard(at, 0.05)) return;
    const spot = this.wear.hit(at[0], at[1], yaw, this.rng.range(0, 6));
    if (spot.hits < 2) return;
    this.events.push({ type: 'wear', spot: { ...spot } });
    if (spot.level < 1) return;
    const crack = (this.broken = { x: spot.x, y: spot.y, yaw: spot.yaw, seed: spot.seed }),
      n = normalAt(crack.yaw),
      R = this.rng;
    this.physics.split(crack);
    this.events.push({ type: 'break', crack });
    this.waves.push({ t: this.time, x: at[0], y: at[1], power: 1, heat: 1 });
    // everything jumps, and leans away from the crack
    for (const p of this.pieces.values()) {
      const near = Math.exp(-Math.abs(dot(n, p.p) - dot(n, [crack.x, crack.y, 0])) / 4);
      this.physics.nudge(
        p.body,
        add(mul(n, sideOf(crack, p.p[0], p.p[1]) * R.range(2, 4)), [
          R.gauss() * 0.5,
          R.gauss() * 0.5,
          (6 + 8 * near) * R.range(0.85, 1.15),
        ]),
        [R.gauss() * 2, R.gauss() * 2, R.gauss() * 1.5],
      );
    }
    this.fish?.startle(this.time);
  }
  /** Whatever the blade only brushes is pushed aside. */
  private brush(c: Chop, at: Vec3): void {
    const n = normalAt(c.yaw),
      plane: Plane = { n, d: dot(n, at) };
    for (const p of this.pieces.values()) {
      if ((c.hit.on === 'food' && c.hit.piece === p) || this.time - p.born < 0.2 || !underEdge(p, plane, at)) continue;
      const side = Math.sign(dot(n, p.p) - plane.d) || 1;
      this.physics.nudge(p.body, add(mul(n, side * this.rng.range(3, 5)), [0, 0, 1]), [0, 0, this.rng.range(-1, 1)]);
    }
  }
  /** Splits everything under the edge. A run's later strokes stay with the food it started on. Returns whether anything was cut. */
  private divide(c: Chop, i: number, plane: Plane, at: Vec3): boolean {
    const f = c.food!,
      held = c.hit.on === 'food' ? c.hit.piece : null,
      met = this.met(plane, at, held && this.pieces.has(held.id) ? held : null, c.main, c.fresh).filter(
        (p) => i === 0 || p.food === f,
      ),
      cutFoods = new Set<IngredientProfile>();
    for (const p of met) {
      const [way, cut] = this.part(p, plane);
      if (!cut) continue;
      this.replace(p, cut, way, c, i);
      cutFoods.add(p.food);
    }
    for (const g of cutFoods) this.sweep(g);
    const any = cutFoods.has(f) || cutFoods.size > 0;
    if (any && c.walk && i > 0 && f.release.fan)
      // each slice shoves the ones before it along, which makes room for it to fall
      for (const id of c.fresh) {
        const p = this.pieces.get(id);
        if (p && this.time - p.born > 0.05)
          this.physics.nudge(p.body, mul(plane.n, -c.walk * f.release.fan * (p.radius > 0.7 ? 0.14 : 0.3)));
      }
    for (const g of [...cutFoods].sort((a, b) => Number(b === f) - Number(a === f))) {
      this.events.push({ type: 'burst', food: g.id, at, yaw: c.yaw });
      if (i) continue;
      if (g !== c.main) continue; // food that was only in the way is cut, but it is not what this cut was for
      const n = (this.cuts.get(g.id) ?? 0) + 1;
      this.cuts.set(g.id, n);
      this.events.push({ type: 'cut', food: g.id, first: n === 1 });
      // a page on its way always arrives, whatever is clicked meanwhile; another food's page waits for its next cut
      if (c.open || (!this.opened.has(g.id) && !this.pendingOpen))
        this.pendingOpen = {
          food: g,
          at: Math.max(c.at0 - CUT.contact + CUT.openAfter, c.hits[c.hits.length - 1]! + 0.5),
        };
    }
    return any;
  }
  /** The knife never turns for a piece, so a sliver too thin to be sliced again that way breaks across its length instead. */
  private part(p: Piece, plane: Plane): [Plane, Cut | null] {
    const cut = tooThin(p, plane.n) ? null : cutPiece(p, plane, this.rng),
      left = cut && [...cut.above, ...cut.below];
    if (left?.some((q) => q.volume >= FILM * q.radius ** 2)) return [plane, cut];
    const across = planeThrough(p, normalAt(bestYaw(p)), p.p),
      broken = across && cutPiece(p, across, this.rng);
    return broken ? [across, broken] : [plane, cut];
  }
  private replace(p: Piece, cut: Cut, plane: Plane, c: Chop, stroke: number): void {
    const s = this.physics.read(p.body),
      f = p.food,
      r = f.release,
      R = this.rng,
      n = plane.n,
      up: Vec3 = [0, 0, 1],
      more = c.hits.length - 1,
      run = c.walk !== 0 && f === c.food;
    this.physics.remove(p.body);
    this.pieces.delete(p.id);
    this.pins.delete(p.id);
    const vol = (l: Part[]): number => l.reduce((a, b) => a + b.volume, 0),
      va = vol(cut.above),
      vb = vol(cut.below);
    for (const [list, sign, mine, other] of [
      [cut.above, 1, va, vb],
      [cut.below, -1, vb, va],
    ] as const)
      for (const part of list) {
        const held = run && c.walk === sign,
          from = add(p.p, rotate(p.q, sub(part.origin, p.origin))),
          thin = part.thickness / Math.max(0.1, 2 * part.radius),
          vary = R.range(0.84, 1.16),
          tip = mul(cross(up, n), sign);
        let v: Vec3, w: Vec3;
        if (held) {
          v = [0, 0, 0];
          w = [0, 0, 0];
        } else if (run && r.fan) {
          // the first piece is pushed clear; each slice after it topples into the space, a little less far than the last
          const end = stroke === 0,
            k = end ? 1 : 0.7 * (1 - (stroke - 1) / Math.max(1, more)) + 0.12;
          v = add(mul(n, sign * r.fan * k * vary), [R.gauss() * 0.3, R.gauss() * 0.4, r.lift * 0.5]);
          w = add(mul(tip, r.topple * (end ? (thin < 0.5 ? 0.6 : 0.2) : 1) * vary), [
            R.gauss() * 0.3,
            R.gauss() * 0.3,
            R.gauss() * r.spin * 0.6,
          ]);
        } else if (run) {
          // light little pieces jump off the blade and scatter
          const big = part.radius > 0.5,
            k = big ? 0 : R.range(0.5, 1);
          v = add(
            add(mul(n, sign * (big ? r.push : R.range(0.4, 2.6))), mul([-n[1], n[0], 0], big ? 0 : R.gauss() * 3)),
            [0, 0, r.lift * 3.2 * k],
          );
          w = big
            ? [0, 0, R.gauss() * 0.6]
            : add(mul(tip, r.topple * 1.5 * vary), [R.gauss() * r.topple, R.gauss() * r.topple, R.gauss() * r.spin]);
        } else {
          const share = Math.min(1, (1.6 * other) / (mine + other)),
            fall = thin < 0.62 ? 1 : 0.25;
          v = add(
            s.v,
            add(mul(n, sign * r.push * share * vary), [
              R.gauss() * 0.18 * share,
              R.gauss() * 0.22 * share,
              r.lift * share,
            ]),
          );
          w = add(
            s.w,
            add(mul(tip, r.topple * fall * vary), [
              R.gauss() * 0.3 * share,
              R.gauss() * 0.3 * share,
              R.gauss() * r.spin * share,
            ]),
          );
        }
        const length = p.length,
          whole = p.whole && (f.cut.axis ? part.thickness > length * 0.42 && part.part.includes(0) : false);
        const piece = this.addPiece(
          { food: f, scale: p.scale, girths: p.girths, whole, length },
          part,
          from,
          p.q,
          v,
          w,
        );
        if (held) {
          if (stroke < more) this.pins.set(piece.id, { p: from, q: p.q });
          if (c.hit.on === 'food' && c.hit.piece === p) c.hit = { ...c.hit, piece };
        } else if (run) c.fresh.add(piece.id);
      }
  }
  /** Keeps the number of loose pieces bearable: the smallest crumb makes room, so there is always something left to cut. */
  private sweep(f: IngredientProfile): void {
    const list = this.piecesOf(f.id),
      extra = Math.max(0, list.length - Math.ceil(f.cut.maxPieces * this.room)),
      film = list.filter(
        (p) =>
          p.born > this.time - STEP / 2 && p.solids.reduce((v, q) => v + massOf(q).volume, 0) < FILM * p.radius ** 2,
      ),
      worn = film.length < list.length ? film : [];
    if (!extra && !worn.length) return;
    for (const p of new Set([
      ...worn,
      ...list
        .filter((q) => q.born < this.time - 0.05 && !this.pins.has(q.id))
        .sort((a, b) => a.radius - b.radius)
        .slice(0, Math.max(0, extra - worn.length)),
    ]))
      this.brushOff(p);
  }
  private brushOff(p: Piece): void {
    this.physics.remove(p.body);
    this.pieces.delete(p.id);
    p.gone = this.time;
    p.p0 = p.p;
    p.q0 = p.q;
    this.pins.delete(p.id);
    this.swept.set(p.id, p);
  }
  /** the share of the usual number of pieces that this device can bear */
  private room = 1;
  /** For a device that cannot keep up: brushes away the smallest crumbs and allows fewer until there is fresh food. Returns false when there is nothing left to brush away. */
  tidy(): boolean {
    let gone = false,
      share = this.room;
    while (!gone && share > 1 / 8) {
      share /= 2;
      for (const f of INGREDIENTS)
        for (const p of this.piecesOf(f.id)
          .sort((a, b) => b.radius - a.radius)
          .slice(Math.ceil(f.cut.maxPieces * share))) {
          const inUse =
            this.pins.has(p.id) ||
            this.carried?.list.some((c) => c.piece === p) ||
            (this.chop?.hit.on === 'food' && this.chop.hit.piece === p);
          if (inUse) continue;
          this.brushOff(p);
          gone = true;
        }
    }
    if (gone) this.room = share; // otherwise it was not the pieces that made it slow
    return gone;
  }
  /** After the last stroke the hand lets go, and what it held settles back a little. */
  private release(c: Chop, n: Vec3): void {
    for (const id of this.pins.keys()) {
      const p = this.pieces.get(id);
      if (p) this.physics.setVelocity(p.body, mul(n, c.walk * c.food!.release.push * 0.35), [0, 0, 0]);
    }
    this.pins.clear();
  }
  /** The caught fish turns into ordinary food in the shape it has at that moment. */
  private land(c: Chop): void {
    const f = this.fish!,
      food = c.food!,
      s = this.physics.read(f.body),
      k = food.place[this.layout].scale;
    f.skin.update(f.pose);
    const solids = f.skin.solids.map((x) => ({ ...x, pos: x.pos.slice(), nor: x.nor.slice() })),
      off = mul(f.pose.point(0), k),
      base: Vec3 = [-off[0], -off[1], -off[2] + f.mid * k];
    // stored relative to the straight fish, so inside pictures line up
    const part = settle(
        solids.map((x) => translate(x, [0, 0, 0])),
        solids.map((_, i) => i),
        base,
      )!,
      com = sub(part.origin, base);
    this.physics.remove(f.body);
    this.fish = null;
    const girths = f.rest.map((x) => girthOf(x, food.inside.core)),
      [a, b] = spanOf(part.solids.slice(0, 1), [1, 0, 0]);
    const piece = this.addPiece(
      { food, scale: k, girths, whole: true, length: b - a },
      part,
      add(s.p, rotate(s.q, com)),
      s.q,
      [0, 0, 0],
      [0, 0, 0],
    );
    const yaw = c.yaw /* c.turned ? c.yaw : bestYaw(piece) */,
      n = normalAt(yaw);
    c.yaw = yaw;
    const plane = planeThrough(piece, n, c.at)!;
    c.at = add(c.at, mul(n, plane.d - dot(n, c.at)));
    const plan = this.plan(piece, plane, n, food),
      first = c.hits[0]!;
    c.walk = plan.walk;
    c.planes = [plane];
    c.hits = [first];
    c.hit = { on: 'food', piece, at: c.at };
    for (let i = 1; i <= plan.more; i++) {
      c.hits.push(first + i * food.cut.gap);
      c.planes.push({ n, d: plane.d + c.walk * i * food.cut.step * k });
    }
    const now = c.enter[0]!;
    Object.assign(c, this.timing(c.hits, c.planes, c.at, food, 0, c.start));
    c.enter[0] = now;
    c.upright = this.upright(c.walk, plane, c.hit);
  }

  /** Runs a cut that is under way to its end at once, for when the page is covered or hidden. */
  finish(): void {
    this.queue = [];
    for (let i = 0; this.chop && i < 240; i++) this.step();
  }

  // ---------------------------------------------------------------- one fixed step
  step(): void {
    this.time += STEP;
    const c = this.chop;
    if (c) {
      if (c.hit.on === 'food' && this.time < c.enter[0]!) {
        const p = this.pieces.get(c.hit.piece.id);
        if (p) this.physics.setVelocity(p.body, [0, 0, 0], [0, 0, 0]);
      }
      while (
        c.done < c.hits.length &&
        (c.split <= c.done ? this.time >= c.enter[c.split]! - 1e-6 : this.time >= c.hits[c.done]! - 1e-6)
      ) {
        if (c.split <= c.done) this.enter(c, c.split++);
        else this.stroke(c, c.done++);
      }
      const last = c.hits[c.hits.length - 1]!;
      if (this.queue.length && this.time > last + 0.02) {
        const q = this.queue.shift()!;
        this.begin(q);
      } else if (this.time > last + 0.45) this.chop = null;
    }
    for (const [id, at] of this.pins) {
      const p = this.pieces.get(id);
      if (!p || !c) {
        this.pins.delete(id);
        continue;
      }
      this.physics.place(p.body, at.p, at.q);
      this.physics.setVelocity(p.body, [0, 0, 0], [0, 0, 0]);
    }
    this.spread();
    this.hold();
    this.physics.step();
    this.physics.limit(40, 26);
    for (const p of this.pieces.values()) {
      const s = this.physics.read(p.body);
      p.p0 = p.p;
      p.q0 = p.q;
      p.p = s.p;
      p.q = s.q;
      if (s.p[2] < -3 || !Number.isFinite(s.p[2])) {
        this.physics.place(
          p.body,
          [Math.max(-4, Math.min(4, s.p[0] || 0)), Math.max(-2.5, Math.min(2.5, s.p[1] || 0)), 1],
          p.q,
        );
        this.falling++;
      }
    }
    for (const [id, p] of this.swept) if (this.time - p.gone! > SWEEP) this.swept.delete(id);
    const f = this.fish;
    if (f) {
      f.step(this.time, this.still);
      for (const d of f.spray.splice(0)) this.events.push({ type: 'spray', drops: d });
      for (const s of f.slaps.splice(0)) {
        this.events.push({ type: 'slap', ...s });
        this.waves.push({ t: this.time, x: s.x, y: s.y, power: 0.22 * s.power, heat: 0 });
      }
    }
    if (this.pendingOpen && this.time >= this.pendingOpen.at) {
      const { food } = this.pendingOpen;
      this.pendingOpen = null;
      this.opened.add(food.id);
      this.events.push({ type: 'open', section: food.section, food: food.id });
    }
  }
  /** The thump travels outward and kicks up whatever it reaches. */
  private spread(): void {
    for (const w of this.waves) {
      if (this.time - w.t > 0.3) continue;
      for (const p of this.pieces.values()) {
        const a = arrival(w, p.p[0], p.p[1]);
        if (
          a.at > this.time ||
          a.at <= this.time - STEP ||
          this.time - p.born < 0.2 ||
          this.pins.has(p.id) ||
          this.still
        )
          continue;
        const s = this.physics.read(p.body);
        if (Math.abs(s.v[2]) > 1.5) continue;
        const loose = Math.min(6, this.cuts.get(p.food.id) ?? 0),
          k = a.strength * (1 + 0.17 * loose),
          light = p.radius < 0.7 ? 1.15 : 0.9,
          R = this.rng;
        if (k < 0.1 && s.asleep) continue;
        this.physics.nudge(
          p.body,
          [0, 0, 7.2 * k * light],
          [R.gauss() * k * 1.1, R.gauss() * k * 1.1, R.gauss() * k * 0.5],
        );
      }
      if (this.fish && !this.still) {
        const a = arrival(w, this.fish.p[0], this.fish.p[1]);
        if (a.at <= this.time && a.at > this.time - STEP) this.physics.nudge(this.fish.body, [0, 0, 4 * a.strength]);
      }
    }
  }

  // ---------------------------------------------------------------- facts for tests and the page
  get spots(): readonly Wear[] {
    return this.wear.spots;
  }
  get awake(): number {
    return this.physics.awake;
  }
  get rescues(): number {
    return this.falling;
  }
  piecesOf(id: FoodId): Piece[] {
    return [...this.pieces.values()].filter((p) => p.food.id === id);
  }
  /** A point on the biggest piece of a food, for keyboard aiming. */
  middleOf(id: FoodId): Vec3 | null {
    if (id === 'fish' && this.fish) return this.fish.p;
    let best: Piece | null = null,
      v = 0;
    for (const p of this.piecesOf(id)) {
      const m = massOf(p.solids[0]!).volume;
      if (m > v) {
        v = m;
        best = p;
      }
    }
    return best && best.p;
  }
  free(): void {
    this.physics.free();
  }
}

/** Food in the hand: how far it is lifted, how much further to get over other food, how eagerly it follows, its top speed, and the most speed it keeps when let go. */
const CARRY = { lift: 0.4, over: 2.2, pull: 20, fastest: 18, toss: 5 };
/** Slicing this again in the same direction would leave only film. */
const tooThin = (p: Piece, n: Vec3): boolean => {
  const [lo, hi] = reachAcross(p, n);
  return hi - lo < 0.12;
};
/** How long a crumb takes to shrink away, in seconds. */
export const SWEEP = 0.28;
/** A piece thinner than about this, measured against its size, is a shaving nobody can see or cut. It shrinks away at once. */
const FILM = 0.008;
/** Gives a round shape a small flat spot where it rests. */
function withFoot(hull: Float32Array, depth: number): Float32Array {
  let low = 0;
  for (let i = 0; i < hull.length; i += 3) if (hull[i + 2]! < hull[low + 2]!) low = i;
  const [x, y, z] = [hull[low]!, hull[low + 1]!, hull[low + 2]! + depth],
    out: number[] = [],
    r = Math.sqrt(2 * depth);
  for (let i = 0; i < hull.length; i += 3) if (hull[i + 2]! > z) out.push(hull[i]!, hull[i + 1]!, hull[i + 2]!);
  for (let k = 0; k < 12; k++) out.push(x + r * Math.cos(k * RAD * 30), y + r * Math.sin(k * RAD * 30), z);
  return new Float32Array(out);
}
