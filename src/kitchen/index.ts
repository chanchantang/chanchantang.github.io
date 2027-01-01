import * as THREE from 'three';
import { pause } from './pause';
import { KitchenAudio } from './audio/audio';
import { Clock } from './clock';
import { before, overCrack, sideOf, type Half } from './board';
import { BOARD, CAMERA_Z, COUNTER_Z, CUT, FRAME, PORTRAIT_BELOW, STEP, spreadOf, type LayoutId } from './config';
import { normalAt } from './cut/pieces';
import type { KitchenEvents, PropAction, SimEvent } from './events';
import { INGREDIENTS, profileOf } from './ingredients/registry';
import type { FoodId } from './ingredients/types';
import { listen } from './input/pointer';
import { HELD, mixGrip, type Grip } from './knife/chop';
import { EDGE, HANDLE_END } from './knife/shape';
import { clamp, lerp, smooth, type Vec3 } from './math';
import { readModels, type Models } from './models';
import { Physics } from './physics/world';
import { EFFORT, Governor, levelFor, SHARP } from './quality';
import { Kitchen, type Hit } from './sim';
import { viewDrop } from './thump/heat';
import { Changes } from './view/changes';
import { Drops } from './view/drops';
import { Guide } from './view/guide';
import { KnifeView, seen } from './view/knife';
import { Labels, type PropId } from './view/labels';
import { loadLook, makeShine, makeSun, makeSurroundings, shared } from './view/light';
import { Materials, loadTextures } from './view/materials';
import { unpack } from './unpack';
import { FoodView } from './view/meshes';
import { Props } from './view/props';
import { SCENERY, Stage } from './view/stage';
import { Tally } from './view/tally';

export type { KitchenEvents, PropAction } from './events';
export type { FoodId, SectionId } from './ingredients/types';
export { INGREDIENTS, profileOf } from './ingredients/registry';

export interface KitchenOptions {
  base: string;
  muted: boolean;
  reducedMotion: boolean;
  skipArrival: boolean;
  /** keep running on a device that is far too slow */ patient?: boolean;
  /** cuts already made in this visit */ cuts?: number;
  seed?: number;
}
type Over = { kind: 'sim'; hit: Hit } | { kind: 'label'; food: FoodId } | { kind: 'prop'; prop: PropId } | null;
const ACTION: Record<PropId, PropAction> = { radio: 'sound', bowl: 'fresh' };
/** Fresh food falls onto the board one after another: when the first lets go, how far apart they are, and how long each falls, in seconds. */
const DROP = { wait: 0.3, apart: 0.1, fall: 0.3 };
/** How each food sounds when it lands: the heavier, the louder and lower. */
const LANDS: Record<FoodId, { gain: number; pitch: number }> = {
  tomato: { gain: 0.75, pitch: 0.95 },
  eggplant: { gain: 0.8, pitch: 0.85 },
  carrot: { gain: 0.65, pitch: 1.12 },
  cheese: { gain: 0.7, pitch: 1 },
  scallion: { gain: 0.45, pitch: 1.3 },
  fish: { gain: 0.6, pitch: 1 },
};
/** Lying flat when nobody holds it: on the counter, or in the tall layout along the bottom of the board. */
const PUT_DOWN: Record<LayoutId, Grip> = {
  desktop: { yaw: 90, roll: 5, pitch: 0, lift: -0.52, push: 0 },
  portrait: { yaw: 90, roll: 5, pitch: 0, lift: 0.17, push: 0 },
};
const PUT_DOWN_AT: Record<LayoutId, [number, number]> = { desktop: [-0.6, -4.93], portrait: [-0.5, -6.16] };
/** Either way round, the knife covers the same place: its middle stays put. */
function putDownAt(l: LayoutId, yaw: number): [number, number] {
  const [x, y] = PUT_DOWN_AT[l],
    cx = 0.38,
    cy = (EDGE[1] + HANDLE_END) / 2,
    turn = (a: number): [number, number] => {
      const c = Math.cos((a * Math.PI) / 180),
        s = Math.sin((a * Math.PI) / 180);
      return [cx * c - cy * s, cx * s + cy * c];
    },
    a = turn(PUT_DOWN[l].yaw),
    b = turn(yaw);
  return [x + a[0] - b[0], y + a[1] - b[1]];
}

/** A press on food becomes a cut if it is short, and picks the food up if the button stays down this long (ms) or the mouse moves this far (px). Let go again soon and in the same place, it was a slow click after all. */
const HOLD = { after: 170, slip: 7, slow: 600 };

/** Drawings a second while nothing moves but the breathing fish. That is smooth enough for a breath of two seconds, and saves a phone's battery. */
const REST = 30;
/** The share of the loading that is over once every file is there. */
const DOWNLOADED = 0.78;

/** The living kitchen. The page talks to it only through this class and the events it is given. */
export class KitchenApp {
  private renderer!: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(20, 1, 5, 60);
  private sun: THREE.DirectionalLight | null = null;
  private clock = new Clock();
  private models!: Models;
  private materials!: Materials;
  private sim!: Kitchen;
  private stage!: Stage;
  private food!: FoodView;
  private knife!: KnifeView;
  private labels!: Labels;
  private props!: Props;
  private drops!: Drops;
  private guide = new Guide();
  private tally!: Tally;
  /** how many cuts have gone through food */
  cuts = 0;
  readonly audio: KitchenAudio;
  private layout: LayoutId = 'desktop';
  private size = { w: 1, h: 1, unitsW: 16, unitsH: 10 };
  private frame = 0;
  private lastFrame = 0;
  private running = false;
  private dead = false;
  private governor!: Governor;
  /** how long the last frame kept the processor busy, in seconds */
  private work = 0;
  private drawn = 0;
  private changes = new Changes();
  /** when something other than the breathing fish last moved */
  private movedAt = 0;
  // the hand
  private pointer: { x: number; y: number } | null = null;
  private hand: { x: number; y: number; vx: number; vy: number } = { x: 0, y: 0, vx: 0, vy: 0 };
  private present = 0;
  private held = false;
  private touch = false;
  private raise = 0;
  private keyFood: FoodId | null = null;
  private over: Over = null;
  private cutAt: { x: number; y: number } | null = null;
  private overYaw = HELD.yaw;
  private overLift = 0;
  private raised = 0;
  private arriveFrom = 0;
  private stopInput: (() => void) | null = null;
  private watch: ResizeObserver | null = null;
  private fader: HTMLCanvasElement | null = null;
  private plates = new Map<string, Promise<[THREE.Texture, THREE.Texture]>>();

  constructor(
    private canvas: HTMLCanvasElement,
    private events: KitchenEvents,
    private options: KitchenOptions,
  ) {
    this.audio = new KitchenAudio(options.muted);
    this.cuts = options.cuts ?? 0;
  }

  // ---------------------------------------------------------------- starting up
  async start(): Promise<void> {
    try {
      this.renderer = new THREE.WebGLRenderer({
        canvas: this.canvas,
        antialias: true,
        powerPreference: 'high-performance',
      });
      const r = this.renderer;
      r.info.autoReset = false; // `draw` does it, so that the numbers cover every pass of a frame
      r.shadowMap.enabled = true;
      r.shadowMap.type = THREE.PCFShadowMap;
      r.toneMapping = THREE.NoToneMapping;
      r.setClearColor('#2c8e82');
      r.shadowMap.autoUpdate = false; // `draw` says when
      this.governor = new Governor(
        levelFor({
          touch: matchMedia('(pointer: coarse)').matches,
          memory: (navigator as { deviceMemory?: number }).deviceMemory,
          cores: navigator.hardwareConcurrency,
          widest: r.capabilities.maxTextureSize,
        }),
      );
      const base = `${this.options.base}kitchen/`;
      this.measure();
      this.layout = this.wantedLayout();
      const json = async <T>(u: string): Promise<T> => {
        const a = await fetch(u);
        if (!a.ok) throw new Error(`could not load ${u}`);
        return (await a.json()) as T;
      };
      // the pictures report to this by themselves, and the other files do it here
      const files = THREE.DefaultLoadingManager,
        counted = async <T>(name: string, file: Promise<T>): Promise<T> => {
          files.itemStart(name);
          const got = await file;
          files.itemEnd(name);
          return got;
        };
      files.onProgress = (_, got, all) => {
        this.events.progress((DOWNLOADED * got) / all);
      };
      const [index, bin, look, window_, textures, , , shine] = await Promise.all([
        counted('food.json', json<Parameters<typeof readModels>[0]>(`${base}food.json`)),
        counted('food.pack', unpack(`${base}food.pack`)),
        counted('look.pack', loadLook(`${base}look.pack`)),
        new THREE.TextureLoader().loadAsync(`${base}window-light.webp`),
        loadTextures(base, this.upload),
        this.plate(this.layout),
        counted('physics', Physics.load()),
        this.reflections(),
      ]);
      files.onProgress = undefined;
      if (this.dead || !shine) return;
      window_.colorSpace = THREE.NoColorSpace;
      shared.uLook.value = look;
      shared.uWindow.value = window_;
      // all of this takes a while on a phone, so the page gets a chance to answer in between
      await pause();
      this.models = readModels(index, bin);
      await pause();
      if (this.isDead()) return;
      this.materials = new Materials(textures, shine);
      this.scene.environmentRotation.set(0, 0, 0);
      this.scene.matrixWorldAutoUpdate = false; // `draw` does it once for all passes
      this.camera.layers.enable(SCENERY);
      this.knife = new KnifeView(this.models, this.materials);
      this.sim = new Kitchen(this.models, this.layout, this.options.seed ?? (Math.random() * 1e9) | 0);
      this.events.progress(0.85);
      await pause();
      if (this.isDead()) return;
      await this.build(this.layout);
      this.events.progress(0.93);
      await pause();
      if (this.isDead()) return;
      this.sim.still = this.options.reducedMotion;
      this.arriveFrom = this.options.skipArrival || this.options.reducedMotion ? -99 : 0;
      // Compile every material in the background. This must come before the first `resize()`: that draws, and drawing
      // a material that is not compiled yet locks the whole page until it is.
      const warm = this.materials.samples();
      this.scene.add(warm);
      this.drops.warm(true);
      await r.compileAsync(this.scene, this.camera);
      if (this.dead) return;
      this.resize();
      this.watch = new ResizeObserver(() => {
        this.resize();
      });
      this.watch.observe(this.canvas);
      this.stopInput = listen(this.canvas, {
        move: (x, y) => {
          this.touch = false;
          this.held = true;
          this.keyFood = null;
          this.point(x, y);
        },
        leave: () => {
          this.held = false;
          this.pointer = null;
        },
        press: (x, y, t) => {
          this.keyFood = null;
          this.point(x, y);
          this.down(x, y, t);
        },
        lift: (t) => {
          this.up(t);
        },
        tap: (x, y) => {
          this.touchAt(x, y);
          this.press(0.2);
          this.held = false;
        },
        aim: (x, y) => {
          this.touchAt(x, y);
          this.held = true;
        },
        release: (x, y) => {
          this.touchAt(x, y);
          this.press(0.1);
          this.held = false;
        },
        cancel: () => {
          this.held = false;
        },
      });
      this.canvas.addEventListener('webglcontextlost', this.lost);
      this.canvas.addEventListener('webglcontextrestored', this.restored);
      document.addEventListener('visibilitychange', this.visibility);
      this.draw(0);
      this.drops.warm(false);
      this.scene.remove(warm);
      warm.traverse((o) => {
        if (o instanceof THREE.Mesh) (o.geometry as THREE.BufferGeometry).dispose();
      });
      this.draw(0);
      this.resume();
      this.audio.prepare();
      this.events.progress(1);
      this.events.ready();
    } catch (e) {
      this.events.failed(e instanceof Error ? e.message : String(e));
      this.destroy();
    }
  }
  /** Hands a picture to the graphics card as soon as it is there, one at a time, instead of all of them with the first drawing. */
  private upload = (t: THREE.Texture): void => {
    if (!this.dead) this.renderer.initTexture(t);
  };
  /** What the blade mirrors, and the light from all around. Neither needs a download, so there is time for it while those are under way. */
  private async reflections(): Promise<THREE.Texture | null> {
    await pause();
    if (this.dead) return null;
    const shine = makeShine(this.renderer);
    await pause();
    if (!this.dead) this.scene.environment = makeSurroundings(this.renderer);
    return shine;
  }
  /** After waiting, when the kitchen may have been closed in the meantime. */
  private isDead(): boolean {
    return this.dead;
  }
  private plate(l: LayoutId): Promise<[THREE.Texture, THREE.Texture]> {
    // the size on screen once this layout is shown, which may not be the one shown now
    const [, tall] = this.frameOf(l),
      small = ((this.size.h * Math.min(devicePixelRatio, 2)) / tall) * FRAME[l].plate[0] < 2300,
      key = l + (small ? '-small' : '');
    let p = this.plates.get(key);
    if (!p) {
      const get = async (k: string): Promise<THREE.Texture> => {
        const t = await new THREE.TextureLoader().loadAsync(
          `${this.options.base}kitchen/${l}-${k}${small ? '-small' : ''}.webp`,
        );
        t.colorSpace = THREE.SRGBColorSpace;
        t.wrapS = t.wrapT = THREE.MirroredRepeatWrapping;
        t.anisotropy = 4;
        this.upload(t);
        return t;
      };
      p = Promise.all([get('sun'), get('shade')]);
      this.plates.set(key, p);
    }
    return p;
  }
  /** Puts together everything that depends on the shape of the screen. */
  private async build(l: LayoutId): Promise<void> {
    const [sun, shade] = await this.plate(l),
      old = this.stage as Stage | undefined,
      marks = old?.marks.list.slice() ?? [],
      from = old?.layout;
    if (old) {
      this.scene.remove(
        old.group,
        this.labels.group,
        this.tally.mesh,
        this.props.group,
        this.drops.group,
        this.food.group,
      );
      this.food.clear();
    }
    const past = old ? [old, this.labels, this.tally, this.props, this.drops] : [];
    if (this.sun) {
      this.scene.remove(this.sun, this.sun.target);
      this.sun.shadow.map?.dispose();
    }
    this.plates.clear();
    this.layout = l;
    const [w, h] = l === 'desktop' ? [17.5, 11] : [9.8, 18.4];
    this.sun = makeSun(this.sharp.shadow, w, h);
    this.stage = new Stage(this.renderer, l, sun, shade);
    this.food = new FoodView(this.sim, this.materials);
    this.labels = new Labels(l, { radio: this.audio.muted ? 'Sound off' : 'Sound on', bowl: 'Start fresh' });
    this.tally = new Tally(l, this.cuts);
    this.props = new Props(l, this.models, this.materials);
    this.props.sound(!this.audio.muted);
    this.drops = new Drops(l, (x, y) => this.sim.foodAt(x, y));
    for (const g of [this.labels.group, this.tally.mesh, this.drops.group, this.guide.mesh])
      g.traverse((o) => {
        o.layers.set(SCENERY);
      });
    this.scene.add(
      this.stage.group,
      this.labels.group,
      this.tally.mesh,
      this.props.group,
      this.drops.group,
      this.food.group,
      this.knife.mesh,
      this.guide.mesh,
      this.sun,
      this.sun.target,
    );
    if (from && from !== l) {
      const [a, b] = [BOARD[from], BOARD[l]];
      for (const m of marks) this.stage.marks.stamp({ ...m, x: (m.x * b[0]) / a[0], y: (m.y * b[1]) / a[1] });
    } else for (const m of marks) this.stage.marks.stamp(m);
    this.changes.all();
    this.halves = [];
    this.stage.worn(this.sim.spots);
    this.tear('before');
    if (past.length) {
      // what both layouts draw with is only kept if the new one asks for it before the old one is gone
      this.renderer.compile(this.scene, this.camera);
      this.stage.updateContact(this.scene);
      for (const p of past) p.dispose();
    }
  }

  // ---------------------------------------------------------------- fitting the window
  private measure(): void {
    const b = this.canvas.getBoundingClientRect();
    this.size.w = Math.max(1, b.width);
    this.size.h = Math.max(1, b.height);
  }
  private wantedLayout(): LayoutId {
    return innerWidth / innerHeight < PORTRAIT_BELOW ? 'portrait' : 'desktop';
  }
  private switching = false;
  /** how far the radio, bowl, dish and papers have moved outward for this screen */
  apart = 0;
  private resize(): void {
    if (this.dead) return;
    this.measure();
    const { w, h } = this.size,
      want = this.wantedLayout();
    if (want !== this.layout && !this.switching) {
      this.switching = true;
      void this.plate(want)
        .then(async () => {
          if (this.dead) return;
          this.sim.relayout(want);
          await this.build(want);
          this.switching = false;
          this.arriveFrom = -99;
          this.resize();
        })
        .catch(() => {
          this.switching = false;
        });
    }
    const [wide, tall] = this.frameOf(this.layout),
      aspect = w / h;
    this.size.unitsH = tall;
    this.size.unitsW = wide;
    this.camera.fov = (2 * Math.atan(tall / 2 / CAMERA_Z) * 180) / Math.PI;
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    this.apart = spreadOf(this.layout, (this.size.unitsW / 2) * (1 - COUNTER_Z / CAMERA_Z));
    // a small kitchen gets bigger writing; beside the board only as far as there is room
    const unit = w / this.size.unitsW,
      k = this.layout === 'desktop' ? clamp(62 / unit, 1, 1.55) : clamp(40 / unit, 1, 1.25);
    this.labels.enlarge(k, this.layout === 'desktop' ? Math.min(k, 1.1 + this.apart * 0.5) : k);
    this.tally.enlarge(k);
    this.props.spread(this.apart);
    this.labels.spread(this.apart);
    this.tally.spread(this.apart);
    this.sim.moveProps(this.apart);
    const { pixels, finer } = this.sharp;
    this.renderer.setPixelRatio(Math.min(finer ? devicePixelRatio * 1.5 : devicePixelRatio, pixels));
    this.renderer.setSize(w, h, false);
    this.wake(); // a canvas that changes its size is empty until it is drawn on
    if (!this.running) this.draw(0);
  }
  /** How much of the kitchen a layout shows on this screen, in board units. */
  private frameOf(l: LayoutId): [number, number] {
    const [nw, nh] = FRAME[l].need,
      aspect = this.size.w / this.size.h,
      tall = Math.max(nh, nw / aspect);
    return [tall * aspect, tall];
  }
  /** Screen position to a point at board height. */
  private toBoard(x: number, y: number): [number, number] {
    const b = this.canvas.getBoundingClientRect();
    return [((x - b.left) / b.width - 0.5) * this.size.unitsW, (0.5 - (y - b.top) / b.height) * this.size.unitsH];
  }
  /** Board point to screen pixels, for tests and for placing the page's own buttons. */
  toScreen(x: number, y: number, z = 0): [number, number] {
    const b = this.canvas.getBoundingClientRect(),
      k = CAMERA_Z / (CAMERA_Z - z);
    return [
      b.left + ((x * k) / this.size.unitsW + 0.5) * b.width,
      b.top + (0.5 - (y * k) / this.size.unitsH) * b.height,
    ];
  }

  // ---------------------------------------------------------------- the hand
  private busyUntil = 0;
  private point(x: number, y: number): void {
    this.pointer = { x, y };
    this.wake();
  }
  /** Something is about to happen that `calm` cannot see coming. */
  private wake(): void {
    this.busyUntil = performance.now() + 700;
  }
  /** Nothing moves but the fish, breathing. The knife may be in the hand, as long as the hand is still. */
  private get calm(): boolean {
    const now = performance.now(),
      { chop, fish, awake, waves, time } = this.sim;
    return (
      now > this.busyUntil &&
      now - this.movedAt > 250 &&
      !chop &&
      !this.grip &&
      !this.arriving &&
      (fish ? fish.state === 'calm' && awake <= 1 : awake === 0) &&
      this.drops.waterCount === 0 &&
      !waves.some((w) => time - w.t < 0.6) // the ring that spreads from a blow
    );
  }
  private touchAt(x: number, y: number): void {
    if (!this.touch || !this.held) {
      const [bx, by] = this.toBoard(x, y);
      if (this.raise < 0.05) {
        this.hand.x = bx;
        this.hand.y = by;
      }
    }
    this.touch = true;
    this.keyFood = null;
    this.point(x, y);
  }
  private look(): Over {
    if (!this.pointer) return null;
    const [x, y] = this.toBoard(this.pointer.x, this.pointer.y),
      o: Vec3 = [0, 0, CAMERA_Z],
      l = Math.hypot(x, y, CAMERA_Z),
      d: Vec3 = [x / l, y / l, -CAMERA_Z / l];
    let hit = this.sim.pick(o, d);
    if (hit.on === 'board') {
      // near enough counts: thin stalks and small slices are hard to hit exactly, more so with a finger
      const r = this.touch ? 0.3 : 0.12;
      for (let i = 0; i < 8 && hit.on === 'board'; i++) {
        const a = (i * Math.PI) / 4,
          n = this.sim.pick(o, [d[0] + (Math.cos(a) * r) / CAMERA_Z, d[1] + (Math.sin(a) * r) / CAMERA_Z, d[2]]);
        if (n.on === 'food' || n.on === 'fish') hit = n;
      }
    }
    if (hit.on === 'board' || hit.on === 'counter') {
      const food = this.labels.at(x, y);
      if (food) return { kind: 'label', food };
      const prop =
        this.props.pick(new THREE.Ray(new THREE.Vector3(...o), new THREE.Vector3(...d))) ??
        this.labels.propAt(...seen(x, y, COUNTER_Z));
      if (prop) return { kind: 'prop', prop };
    }
    return { kind: 'sim', hit };
  }
  /** The angle it is put down at: whichever way round is the shorter turn. */
  private downYaw = 90;
  private yawSpeed = 0;
  /** The button went down on food, and it is not clear yet whether this is a cut or a grab. */
  private grip: { hit: Hit & { on: 'food' }; x: number; y: number; since: number; moved: boolean } | null = null;
  private down(x: number, y: number, time: number): void {
    this.up(time);
    const o = this.arriving ? null : this.look();
    if (o?.kind === 'sim' && o.hit.on === 'food') {
      this.audio.unlock();
      this.grip = { hit: o.hit, x, y, since: time, moved: false };
    } else this.press(CUT.contact);
  }
  private up(time: number): void {
    const g = this.grip;
    if (!g) return;
    this.grip = null;
    const held = time - g.since,
      carried = !!this.sim.inHand,
      dragged = carried && (g.moved || held > HOLD.slow);
    this.sim.letGo(!dragged);
    this.canvas.style.cursor = '';
    if (dragged) return;
    // the knife was already on its way while the button was down, so a click feels just as quick
    const now = this.pointer;
    this.pointer = { x: g.x, y: g.y };
    this.press(Math.max(0.06, CUT.contact - held / 1000));
    this.pointer = now;
  }
  private carry(): void {
    const g = this.grip;
    if (!g || !this.pointer) return;
    if (Math.hypot(this.pointer.x - g.x, this.pointer.y - g.y) > HOLD.slip) g.moved = true;
    if (
      !this.sim.inHand &&
      (g.moved || performance.now() - g.since > HOLD.after) &&
      !this.sim.grab(g.hit.piece, g.hit.at) &&
      !this.sim.chop
    ) {
      this.grip = null;
      return;
    }
    if (this.sim.inHand) {
      this.busyUntil = performance.now() + 700;
      this.sim.carry(...seen(...this.toBoard(this.pointer.x, this.pointer.y), this.sim.handHeight));
    }
  }
  private press(lead: number): void {
    this.audio.unlock();
    if (this.arriving) this.arriveFrom = -99;
    const o = (this.over = this.look());
    if (!o) return;
    if (o.kind === 'prop') {
      this.useProp(o.prop);
      return;
    }
    if (o.kind === 'label') {
      if (this.sim.opened.has(o.food)) this.events.open(profileOf(o.food).section, o.food, 'label');
      else this.chopMiddle(o.food, lead);
      return;
    }
    this.cutAt = this.pointer && { ...this.pointer };
    // a big turn of the wrist takes a moment longer, so the knife is seen to turn; the fish does not wait for that
    const yaw = this.sim.yawFor(o.hit),
      turn = Math.abs(yaw - this.overYaw);
    if (o.hit.on === 'food' || turn > 30) {
      this.overYaw = yaw;
      this.yawSpeed = 0;
    } // and it stays turned afterwards
    this.sim.press(o.hit, { lead: lead + (turn > 30 && o.hit.on !== 'fish' ? 0.0009 * Math.min(180, turn) : 0) });
  }
  private useProp(p: PropId): void {
    this.audio.play('counter', { gain: 0.35 });
    this.events.prop(ACTION[p]);
  }
  private chopMiddle(id: FoodId, lead: number, open = false): boolean {
    const m = this.sim.middleOf(id);
    if (!m) return false;
    const l = Math.hypot(m[0], m[1], CAMERA_Z - m[2]),
      hit = this.sim.pick([0, 0, CAMERA_Z], [m[0] / l, m[1] / l, (m[2] - CAMERA_Z) / l]);
    this.sim.press(hit, { lead, open });
    return true;
  }

  // ---------------------------------------------------------------- what the page can ask for
  /** Keyboard focus moved to an ingredient's button. */
  aim(id: FoodId | null): void {
    this.wake();
    this.keyFood = id;
    if (id) {
      this.pointer = null;
      this.touch = false;
    }
  }
  /** An ingredient's button was used. */
  cut(id: FoodId): void {
    this.audio.unlock();
    if (this.arriving) this.arriveFrom = -99;
    this.keyFood = id;
    this.pointer = null;
    this.chopMiddle(id, 0.24, true);
  }
  cancelOpen(): void {
    this.sim.cancelOpen();
  }
  reset(): void {
    this.wake();
    this.governor.fresh();
    this.sim.reset();
    this.sim.opened.clear();
    this.stage.marks.clear();
    this.stage.mend();
    this.stage.worn([]);
    this.labels.torn = null;
    this.halves = [];
    this.drops.clear();
    this.props.fresh();
    this.arriveFrom = this.options.reducedMotion ? -99 : this.clock.time;
    this.landing = 0;
    if (this.options.reducedMotion) this.crossFade();
  }
  setMuted(m: boolean): void {
    this.audio.setMuted(m);
    if (!this.ready) return;
    this.wake();
    this.props.sound(!m);
    this.labels.rename('radio', m ? 'Sound off' : 'Sound on');
    this.relayer();
  }
  setReducedMotion(on: boolean): void {
    this.options.reducedMotion = on;
    if (this.ready) this.sim.still = on;
  }
  /** What the page wants. Whether it runs also depends on the tab being visible and the graphics card being there. */
  private wanted = false;
  pause(): void {
    this.wanted = false;
    this.halt();
  }
  resume(): void {
    this.wanted = true;
    this.run();
  }
  private halt(): void {
    this.running = false;
    cancelAnimationFrame(this.frame);
    this.held = false;
    this.pointer = null;
    this.grip = null;
    this.canvas.style.cursor = '';
    if (this.ready) {
      this.sim.letGo();
      this.sim.finish();
      this.present = 0;
      this.draw(0);
    }
  }
  private run(): void {
    if (!this.wanted || this.running || this.dead || document.hidden) return;
    this.running = true;
    this.wake();
    this.lastFrame = performance.now();
    this.frame = requestAnimationFrame(this.tick);
  }
  private get ready(): boolean {
    return !!this.stage;
  }
  private relayer(): void {
    this.labels.group.traverse((o) => {
      o.layers.set(SCENERY);
    });
  }
  private visibility = (): void => {
    if (document.hidden) {
      if (this.running) this.halt();
      this.audio.suspend();
    } else {
      this.audio.resume();
      this.run();
    }
  };
  private lostTimer = 0;
  private lost = (e: Event): void => {
    e.preventDefault();
    this.running = false;
    cancelAnimationFrame(this.frame);
    this.lostTimer = window.setTimeout(() => {
      this.events.failed('graphics were lost');
      this.destroy();
    }, 4000);
  };
  private restored = (): void => {
    clearTimeout(this.lostTimer);
    this.scene.environment = makeSurroundings(this.renderer);
    this.materials.reflect(makeShine(this.renderer));
    void this.build(this.layout).then(() => {
      this.resize();
      this.running = false;
      this.run();
    });
  };

  // ---------------------------------------------------------------- every frame
  private tick = (now: number): void => {
    if (!this.running) return;
    this.frame = requestAnimationFrame(this.tick);
    const { calm } = this,
      listening = calm && this.governor.curious;
    if (calm && !listening && now - this.lastFrame < 1000 / REST - 5) {
      this.governor.prompt();
      return;
    }
    const since = (now - this.lastFrame) / 1000,
      dt = clamp(since, 0, 0.1);
    /* the first frame can be stamped earlier than the start: time must never run backward */ this.lastFrame = now;
    if (!this.keepUp(since, calm)) return;
    const from = performance.now();
    this.advance(dt);
    if (!listening) this.draw(dt, false, calm);
    this.silent = listening;
    this.work = (performance.now() - from) / 1000;
  };
  /** nothing was drawn in the last frame, to hear how often the screen refreshes by itself */
  private silent = false;
  private get sharp(): (typeof SHARP)[number] {
    return SHARP[this.governor.sharp]!;
  }
  /** Lets the governor look at the last frame and does what it says. Returns false when the kitchen has given up. */
  private keepUp(since: number, calm: boolean): boolean {
    const g = this.governor,
      was = this.sharp;
    if (this.options.patient && since > 0.09) return true;
    switch (this.silent ? g.hear(since, this.work) : g.judge(since, this.work, 1 / (calm ? REST : 60), !calm)) {
      case 'changed':
        if (this.sharp !== was) this.refocus();
        break;
      case 'tidy':
        // everything else was tried: fewer crumbs are better than no kitchen, and the plain menu is better than one that stands still
        if (this.sim.tidy()) break;
        if (g.plainest() === 'changed') {
          this.refocus();
          break;
        }
        this.events.failed('this device is too slow for it');
        this.destroy();
        return false;
    }
    return true;
  }
  /** The picture and the sun's shadows get the sharpness that the governor wants. */
  private refocus(): void {
    this.changes.all();
    const s = this.sun!.shadow;
    s.mapSize.set(this.sharp.shadow, this.sharp.shadow);
    s.map?.dispose();
    s.map = null;
    this.resize();
  }
  private advance(dt: number): void {
    this.carry();
    this.land();
    this.moveHand(dt);
    this.sim.freeze = (s) => {
      if (!this.options.reducedMotion) this.clock.freeze(s);
    };
    this.clock.advance(dt, () => {
      this.sim.step();
    });
    this.react();
  }
  private react(): void {
    for (const e of this.sim.events.splice(0)) this.handle(e);
  }
  private handle(e: SimEvent): void {
    const pan = (x: number): number => x / 14;
    switch (e.type) {
      case 'swing': {
        const f = e.food && profileOf(e.food),
          hard = 0.62 + 0.38 * e.heat;
        if (e.on === 'fish' && !e.dodged) return;
        const wait = e.cuts && f ? this.clockFreeze(f.cut.freeze, e.heat) : 0;
        // little pieces sound lighter and higher; each stroke of a run lands a little differently
        const small = 1 - e.size,
          vary = (i: number): number => (i ? 0.72 * (0.84 + 0.16 * Math.cos(i * 2.4)) : 1);
        e.hits.forEach((h, i) => {
          const at = h + wait;
          if (e.cuts && f)
            this.audio.play(f.sound.cut, {
              gain: f.sound.gain * (1 - 0.3 * small) * vary(i),
              at: e.enters[i]! + (i ? wait : 0),
              pan: pan(e.x),
              pitch: 1 + 0.12 * small,
            });
          // food keeps the board quiet, unless the same stroke was a miss at the fish
          if (!e.cuts || (e.dodged && !i))
            this.audio.play(e.on === 'counter' ? 'counter' : 'knock', {
              gain: hard * (e.on === 'food' && !e.dodged ? 0.4 : 0.9),
              at,
              pan: pan(e.x),
            });
        });
        return;
      }
      case 'contact': {
        if (e.on !== 'counter' && e.on !== 'tap') this.mark(e.x, e.y, e.yaw, e.on === 'board' ? 1.5 : 1.75, e.stroke);
        if (e.food === 'fish') {
          // the strokes overlap, so the first one leads
          this.audio.play('slide', { gain: e.stroke ? 0.54 : 0.9, pan: pan(e.x) });
        }
        if (e.stroke === 0 && this.touch) navigator.vibrate?.(e.heat > 0.3 ? 18 : 9);
        if (this.options.reducedMotion && e.stroke === 0) this.skipAhead();
        return;
      }
      case 'burst':
        if (!this.options.reducedMotion)
          this.drops.burst(profileOf(e.food), e.at, e.yaw, this.sim.piecesOf(e.food).length > 8);
        return;
      case 'spray':
        if (!this.options.reducedMotion) this.drops.spray(e.drops);
        return;
      case 'wear': {
        const { x, y, yaw, level } = e.spot;
        this.stage.worn(this.sim.spots);
        this.audio.play('strain', {
          gain: 0.04 + 0.76 * level ** 1.8, // hardly there at first, a clear warning at the end
          at: 0.012,
          pan: pan(x),
          pitch: 1.1 - 0.25 * level,
        });
        if (level > 0.3 && !this.options.reducedMotion)
          this.drops.splinters(x, y, yaw, Math.round(1 + 7 * level), 0.35);
        return;
      }
      case 'break':
        this.audio.play('snap', { gain: 1.25, pan: pan(e.crack.x) });
        if (!this.options.reducedMotion) this.drops.splinters(e.crack.x, e.crack.y, e.crack.yaw, 70, 2);
        this.tear(this.options.reducedMotion ? 'before' : 'now');
        navigator.vibrate?.(70);
        this.events.broke();
        return;
      case 'slap':
        this.audio.sparse('slap', 0.12, 'slap', { gain: 0.35 + 0.6 * Math.min(1, e.power), pan: pan(e.x) });
        return;
      case 'dodge':
        this.events.cut('fish', false, false);
        return;
      case 'cut':
        this.tally.set(++this.cuts, !this.options.reducedMotion);
        this.events.cut(e.food, true, e.first);
        return;
      case 'open':
        this.events.open(e.section, e.food, this.keyFood ? 'button' : 'cut');
        return;
      case 'caught':
      case 'reset':
        return;
    }
  }
  private clockFreeze(s: number, heat: number): number {
    return this.options.reducedMotion ? 0 : s * (heat > 0.3 ? 0.3 : 1);
  }
  private mark(x: number, y: number, yaw: number, length: number, stroke: number): void {
    const [bw, bh] = BOARD[this.layout];
    const c = this.sim.broken,
      half = c && this.halves.find((h) => h.side === sideOf(c, x, y));
    if (half) [x, y] = before(half, x, y);
    if (Math.abs(x) > bw / 2 - 0.08 || Math.abs(y) > bh / 2 - 0.08) return;
    this.stage.marks.stamp({ x, y, yaw, length: length * (0.94 + 0.12 * Math.random()), deep: stroke ? 0.62 : 0.92 });
  }
  /** Shows the board in two halves. */
  private halves: Half[] = [];
  private tear(when: 'now' | 'before'): void {
    const c = this.sim.broken;
    if (!c) return;
    this.stage.worn(this.sim.spots);
    this.halves = this.stage.split(c, when);
    this.labels.torn = { crack: c, halves: this.halves, k: 0 };
    this.drops.tear((x, y) => {
      const [u, v] = before(
        this.halves.find((h) => h.side === sideOf(c, x, y))!,
        x,
        y,
      );
      return overCrack(c, u, v, sideOf(c, x, y));
    });
  }
  /** Reduced motion: no tumbling. The picture fades from before the cut to after it. */
  private skipAhead(): void {
    this.crossFade();
    for (let i = 0; i < 2.5 / STEP; i++) {
      this.sim.step();
      if (i > 40 && this.sim.awake === 0 && !this.sim.chop) break;
    }
    this.react();
  }
  private crossFade(): void {
    this.draw(0);
    const f = (this.fader ??= document.createElement('canvas'));
    f.width = this.canvas.width;
    f.height = this.canvas.height;
    f.getContext('2d')!.drawImage(this.canvas, 0, 0);
    f.className = 'kitchen-fade';
    f.setAttribute('aria-hidden', 'true');
    this.canvas.after(f);
    f.getAnimations().forEach((a) => {
      a.cancel();
    });
    f.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 220, easing: 'ease-out' }).onfinish = () => {
      f.remove();
    };
  }

  private moveHand(dt: number): void {
    const h = this.hand,
      k = this.keyFood && this.sim.middleOf(this.keyFood),
      blade = this.sim.blade();
    let target: [number, number] | null = null;
    if (this.pointer) target = this.toBoard(this.pointer.x, this.pointer.y);
    else if (k) target = [(k[0] * CAMERA_Z) / (CAMERA_Z - k[2]), (k[1] * CAMERA_Z) / (CAMERA_Z - k[2])];
    const carried = this.sim.inHand,
      here = !!target && !carried && (this.held || !!this.keyFood || (!!blade && blade.hold > 0.02));
    if (target) {
      const px = h.x,
        py = h.y,
        ease = k && !this.pointer ? 1 - Math.exp(-dt * 11) : 1;
      h.x = lerp(h.x, target[0], ease);
      h.y = lerp(h.y, target[1], ease);
      if (dt > 0) {
        const f = 1 - Math.exp(-dt * 12);
        h.vx = lerp(h.vx, (h.x - px) / dt, f);
        h.vy = lerp(h.vy, (h.y - py) / dt, f);
      }
    } else {
      h.vx *= Math.exp(-dt * 10);
      h.vy *= Math.exp(-dt * 10);
    }
    this.present = clamp(this.present + (here ? dt / 0.2 : -dt / 0.42), 0, 1);
    this.raise = this.present;
    this.over = carried ? null : !this.sim.chop && this.held ? this.look() : this.sim.chop ? this.over : null;
    let food: FoodId | null = this.keyFood,
      prop: PropId | null = null,
      yaw = this.overYaw;
    const o = this.over;
    this.guide.hide();
    // after a cut the hand stays as it was until the pointer moves, so the knife never turns by itself
    if (this.cutAt && (!this.pointer || Math.hypot(this.pointer.x - this.cutAt.x, this.pointer.y - this.cutAt.y) > 9))
      this.cutAt = null;
    const settled = !!this.cutAt;
    if (carried) food = carried.food.id; // the knife is put down meanwhile
    if (o?.kind === 'label') food = o.food;
    if (o?.kind === 'prop') prop = o.prop;
    if (o?.kind === 'sim' && (o.hit.on === 'food' || o.hit.on === 'fish')) {
      food = o.hit.on === 'food' ? o.hit.piece.food.id : null;
      if (settled) yaw = this.overYaw;
      else if (!this.sim.chop) {
        yaw = this.sim.yawFor(o.hit);
      }
    } else if (o?.kind === 'sim' && !settled && !this.sim.chop) yaw = this.sim.yawFor(o.hit);
    else if (k && this.keyFood !== 'fish' && !this.sim.chop) {
      const p = this.sim.piecesOf(this.keyFood!)[0];
      if (p) yaw = this.sim.yawFor({ on: 'food', piece: p, at: p.p });
    }
    if (settled) yaw = this.overYaw;
    // put away, it keeps its angle and only makes the short turn to lie flat, whichever way round that is
    const away = !here && !this.touch && !this.touchOnly;
    if (away) {
      if (this.present > 0) yaw = this.overYaw;
      else yaw = this.overYaw = this.downYaw;
    }
    // a knife is the same after a half or full turn too far, so it never spins the long way round
    if (!this.sim.chop && Math.abs(yaw - this.overYaw) > 180)
      this.overYaw += 360 * Math.round((yaw - this.overYaw) / 360);
    // it picks up speed and slows down again, rather than starting at full speed
    if (this.sim.chop) this.yawSpeed = 0;
    else {
      const w = 19,
        off = this.overYaw - yaw,
        c = this.yawSpeed + w * off,
        e = Math.exp(-w * dt);
      this.overYaw = yaw + (off + c * dt) * e;
      this.yawSpeed = (this.yawSpeed - w * c * dt) * e;
    }
    // dashes on whatever the whole edge would go through, wherever the pointer is
    if (o?.kind === 'sim' && this.present > 0.6 && !this.sim.chop && !settled) {
      const p = this.sim.preview(o.hit, yaw);
      if (p) this.guide.show(p.lines, p.plane.n);
    }
    this.overLift = lerp(
      this.overLift,
      food || (o?.kind === 'sim' && o.hit.on === 'fish') ? 0.25 : 0,
      1 - Math.exp(-dt * 12),
    );
    this.labels.highlight(food, prop);
    for (const p of this.sim.pieces.values()) {
      const on = p.whole && p.food.id === food && !carried && !this.sim.chop ? 0.07 : 0,
        now = this.food.lift.get(p.id) ?? 0,
        next = lerp(now, on, 1 - Math.exp(-dt * 18));
      if (next > 0.001) this.food.lift.set(p.id, next);
      else this.food.lift.delete(p.id);
    }
    this.canvas.style.cursor = carried ? 'grabbing' : prop || o?.kind === 'label' ? 'none' : '';
    // place the knife: free hand, cutting, or lying on the counter
    const sway = this.options.reducedMotion ? 0 : 1,
      swing: Grip = {
        yaw: this.overYaw - clamp(h.vx * 0.22, -9, 9) * sway,
        roll: HELD.roll + clamp(h.vx * 0.12, -6, 6) * sway,
        pitch: HELD.pitch + clamp(-h.vy * 0.1, -5, 5) * sway,
        lift: HELD.lift + this.overLift,
        push: 0,
      };
    // held high enough that no part of it goes through what lies below: up at once, down gently
    const room =
      this.present > 0.05
        ? Math.max(
            0,
            this.sim.clearance(
              swing,
              ...seen(h.x, h.y, this.knife.heightOf({ ...swing, lift: swing.lift + this.raised })),
            ) - swing.lift,
          )
        : 0;
    this.raised =
      room > this.raised ? Math.min(room, this.raised + dt * 40) : lerp(this.raised, room, 1 - Math.exp(-dt * 9));
    swing.lift += Math.max(this.raised, room - 0.1);
    this.sim.setRest(swing);
    const g = this.sim.grip(),
      low = smooth(1 - this.present),
      z = this.knife.heightOf(g),
      [fx, fy] = seen(h.x, h.y, z);
    let x = fx,
      y = fy;
    if (blade) {
      x = lerp(fx, blade.x, blade.hold);
      y = lerp(fy, blade.y, blade.hold);
    }
    if (this.touch || this.touchOnly) {
      const edge = -this.size.unitsH / 2 - 3;
      this.knife.place(g, x, lerp(y, edge, low));
      this.knife.mesh.visible = this.present > 0.001;
    } else {
      const flat = PUT_DOWN[this.layout];
      if (this.present > 0.95) this.downYaw = flat.yaw + 180 * Math.round((this.overYaw - flat.yaw) / 180);
      const [rx, ry] = putDownAt(this.layout, this.downYaw),
        down = mixGrip(g, { ...flat, yaw: this.downYaw }, low);
      this.knife.place(down, lerp(x, rx, low), lerp(y, ry, low));
      this.knife.mesh.visible = true;
    }
  }
  /** the next fresh food to be heard landing */
  private landing: number = INGREDIENTS.length;
  /** Every food is heard at the moment it is seen to touch the board. Each sound is handed over a few frames early and started on time. */
  private land(): void {
    while (this.landing < INGREDIENTS.length) {
      const { id } = INGREDIENTS[this.landing]!,
        at = DROP.wait + this.landing * DROP.apart + DROP.fall - (this.clock.time - this.arriveFrom);
      if (at > 0.05) return;
      const all = at < -1;
      this.landing = all ? INGREDIENTS.length : this.landing + 1; // the fall was cut short, and everything lies there at once
      this.audio.play(id === 'fish' && !all ? 'slap' : 'land', {
        ...LANDS[id],
        at,
        pan: (this.sim.middleOf(id)?.[0] ?? 0) / 14,
      });
    }
  }
  private touchOnly = matchMedia('(hover: none)').matches;
  private get arriving(): boolean {
    return this.clock.time - this.arriveFrom < 1.3;
  }
  /** Food drops in one by one and gives a small bounce. */
  private dropIn = (food: string): number => {
    const i = INGREDIENTS.findIndex((f) => f.id === food),
      t = this.clock.time - this.arriveFrom - DROP.wait - i * DROP.apart,
      { fall } = DROP;
    if (t < 0) return 60;
    if (t < fall) return 9 * (1 - (t / fall) ** 1.3);
    const b = (t - fall) / 0.16;
    return b < 1 ? 0.16 * 4 * b * (1 - b) : 0;
  };

  /** Shadows are only drawn again when something that casts one has moved. `whole` does so at once; otherwise the level may put it off for a frame or two. While all is `calm`, a picture that would be the same as the last one is not drawn. */
  private draw(dt: number, whole = true, calm = false): void {
    if (!this.ready || this.dead) return;
    const t = this.clock.time,
      still = this.options.reducedMotion;
    this.food.sync(this.clock.alpha, this.arriving ? this.dropIn : () => 0);
    this.dent();
    const k = this.stage.update(this.clock.frozen ? 0 : dt);
    if (this.labels.torn) this.labels.torn.k = k;
    this.props.update(dt, t, this.sim.waves, still);
    this.labels.update(dt, this.sim);
    this.tally.update(dt, still);
    this.drops.update(this.clock.frozen ? 0 : dt);
    this.camera.position.set(0, 0, CAMERA_Z + (still ? 0 : viewDrop(this.sim.waves, this.sim.time)));
    this.stage.ripple(this.sim.waves, this.sim.time, !still && this.sharp.ripple);
    this.scene.updateMatrixWorld();
    const { changes } = this,
      { sun, contact } = EFFORT[this.governor.effort]!;
    const moved = changes.look(this.scene),
      breath = this.sim.fish?.skin.breathed;
    if (moved) this.movedAt = performance.now();
    if (calm && !moved && !changes.sun && !changes.contact && breath === this.breath) return;
    this.breath = breath;
    this.drawn++;
    this.renderer.info.reset();
    if (changes.contact && (whole || this.drawn % contact === 0)) {
      this.stage.updateContact(this.scene);
      changes.contact = false;
    }
    if (changes.sun && (whole || this.drawn % sun === 0)) {
      this.renderer.shadowMap.needsUpdate = true;
      changes.sun = false;
    }
    this.renderer.render(this.scene, this.camera);
  }
  /** how the chest of the fish stood in the last picture */
  private breath: number | undefined;
  private dentAmount = 0;
  private dent(): void {
    const c = this.sim.chop,
      on = c && c.hit.on === 'food' && c.food && c.planes[0] && c.split === 0 && c.enter[0]! - this.sim.time < 0.045;
    const p = on && c.hit.on === 'food' ? c.hit.piece : null;
    if (!p || !c || !c.planes[0]) return;
    this.dentAmount = c.food!.cut.dent * smooth(this.sim.time, c.enter[0]! - 0.045, c.enter[0]!);
    if (this.dentAmount > 0) this.food.dent(p, normalAt(c.yaw), c.planes[0].d, this.dentAmount);
  }

  /** Read-only facts for tests and tuning. */
  report(): {
    salt: number;
    pieces: number;
    marks: number;
    water: number;
    awake: number;
    voices: number;
    sounds: number;
    quality: number;
    effort: number;
    /** drawings since the start */ drawn: number;
    /** milliseconds of the processor's time in the last frame */ work: number;
    /** milliseconds between two refreshes of the screen */ beat: number;
    buffer: string;
    layout: LayoutId;
    calls: number;
    triangles: number;
    time: number;
  } {
    const i = this.renderer.info.render;
    return {
      salt: this.props.spilled,
      pieces: this.sim.pieces.size,
      marks: this.stage.marks.list.length,
      water: this.drops.waterCount,
      awake: this.sim.awake,
      voices: this.audio.voiceCount,
      sounds: this.audio.played,
      quality: this.governor.sharp,
      effort: this.governor.effort,
      drawn: this.drawn,
      work: this.work * 1000,
      beat: this.governor.beat * 1000,
      buffer: `${this.canvas.width} x ${this.canvas.height}`,
      layout: this.layout,
      calls: i.calls,
      triangles: i.triangles,
      time: this.clock.time,
    };
  }
  get simulation(): Kitchen {
    return this.sim;
  }
  destroy(): void {
    if (this.dead) return;
    this.dead = true;
    this.running = false;
    cancelAnimationFrame(this.frame);
    clearTimeout(this.lostTimer);
    this.stopInput?.();
    this.watch?.disconnect();
    this.canvas.removeEventListener('webglcontextlost', this.lost);
    this.canvas.removeEventListener('webglcontextrestored', this.restored);
    document.removeEventListener('visibilitychange', this.visibility);
    this.sim?.free();
    if (this.renderer) {
      this.stage?.dispose();
      this.renderer.dispose();
      this.renderer.forceContextLoss(); // otherwise the graphics memory stays taken until the page is left
    }
  }
}
