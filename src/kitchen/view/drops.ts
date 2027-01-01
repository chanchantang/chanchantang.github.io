import * as THREE from 'three';
import { BOARD, COUNTER_Z, type LayoutId } from '../config';
import type { Spray } from '../fish/fish';
import type { IngredientProfile } from '../ingredients/types';
import type { Vec3 } from '../math';
import { Random } from '../random';
import { inKitchen } from './light';
import { Water } from './water';

interface Drop {
  p: Vec3;
  v: Vec3;
  r: number;
  age: number;
  landed: boolean;
  seed?: boolean;
  chip?: THREE.Quaternion;
  /** a splinter, this much longer than wide */ long?: number;
}
const BITS = 170;

/** Blue water from the fish, and juice, seeds and crumbs from food. An accent, never a splash. */
export class Drops {
  readonly group = new THREE.Group();
  private water: Water;
  private bits: Drop[] = [];
  private dry: THREE.InstancedMesh;
  private rough: THREE.InstancedMesh;
  private next = 0;
  private rng = new Random(77);
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private s = new THREE.Vector3();
  private o = new THREE.Vector3();
  private z = new THREE.Vector3(0, 0, 1);
  private d = new THREE.Vector3();
  private c = new THREE.Color();
  /** `height` is how high food stands at a place */
  constructor(
    private layout: LayoutId,
    height: (x: number, y: number) => number,
  ) {
    this.water = new Water(height, (x, y) => this.level(x, y));
    this.group.add(this.water.group);
    const ball = new THREE.SphereGeometry(1, 14, 10),
      solid = inKitchen(new THREE.MeshPhysicalMaterial({ roughness: 0.28, clearcoat: 0.6 }));
    this.dry = new THREE.InstancedMesh(ball, solid, BITS);
    this.rough = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(1, 0),
      inKitchen(new THREE.MeshPhysicalMaterial({ roughness: 0.6, flatShading: true })),
      BITS,
    );
    for (const k of [this.dry, this.rough]) {
      k.frustumCulled = false;
      k.castShadow = true;
      k.receiveShadow = true;
      k.count = 0;
      this.group.add(k);
    }
  }
  /** Is there nothing but counter at this place, although it lies within the board? */
  private open: (x: number, y: number) => boolean = () => false;
  /** The board broke: whatever lay where the gap is now falls into it. */
  tear(open: (x: number, y: number) => boolean): void {
    this.open = open;
    for (const d of this.bits)
      if (d.landed && d.p[2] > -0.1 && open(d.p[0], d.p[1])) {
        d.landed = false;
        d.v = [0, 0, 0];
      }
  }
  spray(d: Spray): void {
    this.water.add(d);
  }
  burst(f: IngredientProfile, at: Vec3, yaw: number, few: boolean): void {
    const e = f.effects,
      r = this.rng,
      a = (yaw * Math.PI) / 180;
    if (e.kind === 'none') return;
    this.c.set(e.colour);
    for (let i = 0; i < (few ? Math.ceil(e.amount / 4) : e.amount); i++) {
      const side = r.sign(),
        along = r.gauss() * 0.5,
        size =
          e.kind === 'juice' ? r.range(0.014, 0.05) : e.kind === 'seeds' ? r.range(0.02, 0.032) : r.range(0.014, 0.05),
        out = r.range(0.8, 3.8);
      const drop: Drop = {
          p: [at[0] - Math.sin(a) * along, at[1] + Math.cos(a) * along, 0.3 + r.next() * 0.4],
          v: [Math.cos(a) * side * out + r.gauss() * 0.8, Math.sin(a) * side * out + r.gauss() * 0.8, r.range(3, 9)],
          r: size,
          age: 0,
          landed: false,
        },
        k = this.next++ % BITS;
      if (e.kind === 'crumbs')
        drop.chip = new THREE.Quaternion().setFromEuler(new THREE.Euler(r.range(0, 6), r.range(0, 6), r.range(0, 6)));
      if (e.kind === 'seeds') {
        drop.seed = true;
        drop.chip = new THREE.Quaternion().setFromAxisAngle(this.z, r.range(0, 6));
      }
      this.bits[k] = drop;
      this.dry.setColorAt(k, this.c);
      this.rough.setColorAt(k, this.c);
    }
    for (const k of [this.dry, this.rough]) if (k.instanceColor) k.instanceColor.needsUpdate = true;
  }
  /** Chips of wood along a crack: a few when the board suffers, many when it breaks. */
  splinters(x: number, y: number, yaw: number, count: number, reach: number): void {
    const r = this.rng,
      a = (yaw * Math.PI) / 180;
    for (let i = 0; i < count; i++) {
      const side = r.sign(),
        along = r.gauss() * reach,
        out = r.range(1, 6),
        k = this.next++ % BITS;
      this.bits[k] = {
        p: [x - Math.sin(a) * along, y + Math.cos(a) * along, 0.08],
        v: [Math.cos(a) * side * out + r.gauss(), Math.sin(a) * side * out + r.gauss(), r.range(4, 13)],
        r: r.range(0.018, 0.05),
        age: 0,
        landed: false,
        long: r.range(1.2, 3.2),
        chip: new THREE.Quaternion().setFromAxisAngle(this.z, r.range(0, 6)),
      };
      this.c.set(r.next() < 0.5 ? '#e9c98c' : '#c99a5a');
      this.dry.setColorAt(k, this.c);
      this.rough.setColorAt(k, this.c);
    }
    for (const k of [this.dry, this.rough]) if (k.instanceColor) k.instanceColor.needsUpdate = true;
  }
  update(dt: number): void {
    this.water.update(dt);
    if (this.bits.every((d) => d.landed) && this.written === this.bits.length) return; // nothing has moved since last time
    for (const d of this.bits) {
      d.age += dt;
      if (d.landed) continue;
      d.v[2] -= 74 * dt;
      for (let k = 0; k < 3; k++) d.p[k] = d.p[k]! + d.v[k]! * dt;
      const floor = this.level(d.p[0], d.p[1]);
      if (d.p[2] < floor + 0.004 && d.v[2] < 0) {
        d.p[2] = floor + 0.004;
        d.landed = true;
        d.age = 0;
      }
    }
    this.write(this.dry, this.bits);
    this.write(this.rough, this.bits);
    this.written = this.bits.every((d) => d.landed) ? this.bits.length : -1;
  }
  /** how many bits lie where they were last drawn, or -1 while any is in the air */
  private written = 0;
  private level(x: number, y: number): number {
    const [w, h] = BOARD[this.layout];
    return Math.abs(x) < w / 2 && Math.abs(y) < h / 2 && !this.open(x, y) ? 0 : COUNTER_Z;
  }
  private write(mesh: THREE.InstancedMesh, list: Drop[]): void {
    list.forEach((d, i) => {
      const chips = mesh === this.rough,
        seed = !!d.seed;
      if (chips !== (!!d.chip && !seed))
        this.s.setScalar(0); // each bit is drawn as a ball or as a chip, not both
      else if (d.chip) {
        this.q.copy(d.chip);
        if (seed) this.s.set(d.r * 1.35, d.r * 0.85, d.r * 0.4);
        else this.s.set(d.r * 1.25 * (d.long ?? 1), d.r * 0.8, d.r * (d.long ? 0.6 : 1));
      } else if (d.landed) {
        this.q.identity();
        this.s.set(d.r * 1.35, d.r * 1.35, d.r * 0.36);
      } else {
        const v = Math.hypot(...d.v);
        this.d.set(d.v[0], d.v[1], d.v[2]).normalize();
        this.q.setFromUnitVectors(this.z, this.d);
        this.s.set(d.r, d.r, d.r * (1 + Math.min(1.1, v * 0.035)));
      }
      mesh.setMatrixAt(i, this.m.compose(this.o.set(...d.p), this.q, this.s));
    });
    mesh.count = list.length;
    mesh.instanceMatrix.needsUpdate = true;
  }
  /** Puts one speck of each kind on the board while loading, so the first splash does not stutter. */
  warm(on: boolean): void {
    if (!on) {
      this.clear();
      return;
    }
    const speck = (): Drop => ({ p: [0, 0, 0.1], v: [0, 0, 0], r: 0.002, age: 0, landed: true });
    this.water.warm();
    this.bits.push(speck());
    this.dry.setColorAt(0, this.c.set('#ffffff'));
    this.rough.setColorAt(0, this.c);
    this.bits.push({ ...speck(), chip: new THREE.Quaternion() });
  }
  get waterCount(): number {
    return this.water.count;
  }
  clear(): void {
    this.open = () => false;
    this.water.clear();
    this.bits = [];
    this.written = 0;
    this.next = 0;
    this.dry.count = this.rough.count = 0;
  }
  dispose(): void {
    this.group.traverse((o) => {
      if (o instanceof THREE.InstancedMesh) {
        (o.geometry as THREE.BufferGeometry).dispose();
        (o.material as THREE.Material).dispose();
        o.dispose();
      }
    });
  }
}
