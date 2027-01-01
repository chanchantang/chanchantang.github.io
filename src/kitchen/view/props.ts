import * as THREE from 'three';
import { BOARD, COUNTER_Z, PROPS, SHAKE_ONLY, type LayoutId, type PropPlace } from '../config';
import type { Models } from '../models';
import { Random } from '../random';
import { arrival, type Thump } from '../thump/heat';
import { inKitchen } from './light';
import type { Materials } from './materials';
import { meshOf } from './meshes';
import type { PropId } from './labels';

/** The papers and the salt are only there to look at. */
type Id = PropId | 'dish' | 'cards';
interface Prop {
  id: Id;
  g: THREE.Group;
  home: number;
  x: number;
  y: number;
  z: number;
  vz: number;
  tx: number;
  ty: number;
  wx: number;
  wy: number;
  rot: number;
  box: THREE.Box3;
}

/** Radio, bowl, cards and salt dish. They hop on a thump without needing real physics. The salt only moves for a hard shake. */
export class Props {
  readonly group = new THREE.Group();
  private list: Prop[] = [];
  private salt: Salt | null = null;
  private led: THREE.MeshPhysicalMaterial;
  private rng = new Random(5);
  constructor(layout: LayoutId, models: Models, materials: Materials) {
    this.led = materials.get('led') as THREE.MeshPhysicalMaterial;
    for (const [id, p] of Object.entries(PROPS[layout]) as [Id, PropPlace][]) {
      const g = new THREE.Group(),
        inner = new THREE.Group();
      inner.position.z = -COUNTER_Z;
      const all = models[id]!,
        flat = all.filter((s) => s.mats[0] === 'ruled' || s.mats[0] === 'cobalt');
      if (id === 'cards') {
        const print = meshOf(flat, materials);
        print.castShadow = false;
        print.position.z = 0.004;
        inner.add(
          print,
          meshOf(
            all.filter((s) => !flat.includes(s)),
            materials,
          ),
        );
      } else inner.add(meshOf(all, materials));
      g.add(inner);
      if (id === 'radio') inner.add(holes(materials));
      if (id === 'dish') {
        this.salt = new Salt((x, y) => {
          const [w, h] = BOARD[layout],
            X = g.position.x + x * p.scale,
            Y = p.y + y * p.scale;
          return Math.abs(X) < w / 2 && Math.abs(Y) < h / 2 ? -COUNTER_Z / p.scale : 0;
        });
        inner.add(this.salt.group);
      }
      g.scale.setScalar(p.scale);
      g.position.set(p.x, p.y, COUNTER_Z);
      g.rotation.z = (p.rot * Math.PI) / 180;
      this.group.add(g);
      g.updateMatrixWorld(true);
      this.list.push({
        id,
        g,
        home: p.x,
        x: p.x,
        y: p.y,
        z: 0,
        vz: 0,
        tx: 0,
        ty: 0,
        wx: 0,
        wy: 0,
        rot: g.rotation.z,
        box: new THREE.Box3().setFromObject(g),
      });
    }
  }
  /** Moves everything outward from the board. `home` is where it was made. */
  spread(by: number): void {
    for (const p of this.list) {
      p.x = p.home + Math.sign(p.home) * by;
      p.g.position.set(p.x, p.y, COUNTER_Z);
      p.g.updateMatrixWorld(true);
      p.box.setFromObject(p.g);
    }
  }
  /** Fresh food on the board: the spilled salt is wiped up. */
  fresh(): void {
    this.salt?.refill();
  }
  get spilled(): number {
    return this.salt?.spilled ?? 0;
  }
  sound(on: boolean): void {
    this.led.color.set(on ? '#8cf08a' : '#5c2a22');
    this.led.emissive.set(on ? '#6cff70' : '#000000');
    this.led.emissiveIntensity = on ? 0.9 : 0;
  }
  pick(ray: THREE.Ray): PropId | null {
    const v = new THREE.Vector3();
    for (const p of this.list) if (p.id !== 'dish' && p.id !== 'cards' && ray.intersectBox(p.box, v)) return p.id;
    return null;
  }
  boxOf(id: Id): THREE.Box3 | null {
    return this.list.find((p) => p.id === id)?.box ?? null;
  }
  private seen = new Set<Thump>();
  update(dt: number, time: number, waves: readonly Thump[], still: boolean): void {
    for (const p of this.list) {
      if (!still)
        for (const w of waves) {
          const a = arrival(w, p.x, p.y);
          if (time < a.at || time - a.at > 0.1 || (w as Thump & { [k: string]: unknown })[`hit_${p.id}`]) continue;
          (w as Thump & { [k: string]: unknown })[`hit_${p.id}`] = true;
          if (p.id === 'dish' && w.heat < SHAKE_ONLY) continue;
          const k = a.strength * (p.id === 'dish' ? w.heat : 1),
            r = this.rng;
          p.vz = Math.max(p.vz, 11 * k);
          p.wx += r.range(-1, 1) * 3.4 * k;
          p.wy += r.range(-1, 1) * 3.4 * k;
          if (p.id === 'dish') this.salt?.kick(k, r);
        }
      p.vz -= 120 * dt;
      p.z += p.vz * dt;
      if (p.z < 0) {
        p.z = 0;
        p.vz = p.vz < -1.2 ? -p.vz * 0.22 : 0;
      }
      p.wx += (-420 * p.tx - 20 * p.wx) * dt;
      p.wy += (-420 * p.ty - 20 * p.wy) * dt;
      p.tx += p.wx * dt;
      p.ty += p.wy * dt;
      p.g.position.z = COUNTER_Z + p.z;
      p.g.rotation.set(p.tx, p.ty, p.rot);
    }
    this.salt?.update(dt);
  }
  dispose(): void {
    this.group.traverse((o) => {
      if (o instanceof THREE.Mesh) o.geometry.dispose();
    });
    this.seen.clear();
  }
}

function holes(materials: Materials): THREE.Object3D {
  const m = new THREE.InstancedMesh(new THREE.CircleGeometry(0.045, 14), materials.get('dark'), 68),
    t = new THREE.Matrix4();
  let n = 0;
  for (let i = 0; i < 9; i++)
    for (let j = 0; j < 8; j++) {
      if ((i === 0 || i === 8) && (j === 0 || j === 7)) continue;
      m.setMatrixAt(n++, t.makeTranslation(-0.56 + i * 0.14, -0.07 + j * 0.14, -0.55 - 0.12 + 0.668));
    }
  m.count = n;
  m.receiveShadow = true;
  return m;
}

/** A soft heap of salt with loose grains. Fast chopping throws grains up over the rim; they land around the dish and stay there until the board is set out fresh. */
class Salt {
  readonly group = new THREE.Group();
  private grains: THREE.InstancedMesh;
  private heap: THREE.Mesh;
  private live = 0;
  private sag = 0;
  private sagV = 0;
  private left = 1;
  private dirty = true;
  /** `flying` 0 resting, 1 in the air */
  private at: {
    x: number;
    y: number;
    z: number;
    vx: number;
    vy: number;
    vz: number;
    s: number;
    flying: number;
    home: [number, number, number];
    q: THREE.Quaternion;
  }[] = [];
  /** `floor` is how much higher than the counter a place is, for grains that reach the board */
  constructor(private floor: (x: number, y: number) => number) {
    const base = BASE,
      r = new Random(9),
      prof = PROFILE,
      down = [...prof].reverse();
    const g = new THREE.LatheGeometry(
        down.map(([x, z]) => new THREE.Vector2(x, z)),
        56,
      ),
      p = g.getAttribute('position') as THREE.BufferAttribute;
    const lump = (a: number, d: number): number =>
      1 + d * (0.07 * Math.sin(3 * a + 1) + 0.045 * Math.sin(5 * a + 2.2) + 0.025 * Math.sin(11 * a));
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i),
        y = p.getY(i),
        z = p.getZ(i),
        a = Math.atan2(z, x),
        d = Math.hypot(x, z),
        k = lump(a, Math.min(1, d / 0.4));
      p.setXYZ(i, x * k, -z * k, y + 0.012 * Math.sin(x * 23 + 1) * Math.sin(z * 19) * Math.min(1, d * 4));
    }
    g.computeVertexNormals();
    const white = inKitchen(
      new THREE.MeshStandardMaterial({
        color: '#fbfaf5',
        roughness: 0.85,
        emissive: '#ffffff',
        emissiveIntensity: 0.03,
      }),
    );
    this.heap = new THREE.Mesh(g, white);
    this.heap.position.z = base;
    this.heap.castShadow = this.heap.receiveShadow = true;
    this.group.add(this.heap);
    const n = 420;
    this.grains = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), white, n);
    this.grains.castShadow = this.grains.receiveShadow = true;
    this.grains.frustumCulled = false;
    for (let i = 0; i < n; i++) {
      const stray = i > n * 0.93,
        a = r.range(0, 6.283),
        d = stray ? r.range(0.56, 0.68) : Math.sqrt(r.next()) * 0.53,
        k = lump(a, Math.min(1, d / 0.4)),
        home: [number, number, number] = [Math.cos(a) * d * k, Math.sin(a) * d * k, base + heapAt(d) + 0.002];
      this.at.push({
        x: home[0],
        y: home[1],
        z: home[2],
        vx: 0,
        vy: 0,
        vz: 0,
        s: r.range(0.012, 0.023),
        flying: 0,
        home,
        q: new THREE.Quaternion().setFromEuler(new THREE.Euler(r.range(0, 6), r.range(0, 6), 0)),
      });
    }
    this.group.add(this.grains);
    this.write();
  }
  /** A hard shake. The harder it is, the more grains jump and the wider they fly. */
  kick(power: number, r: Random): void {
    for (const g of this.at) {
      if (g.flying || r.next() > 0.12 + 0.3 * power) continue;
      const out = Math.hypot(g.x, g.y) > 0.82,
        a = Math.atan2(g.y, g.x) + r.gauss() * 0.9,
        wide = r.next(),
        side = out ? r.range(0.2, 1.4) * power : (0.5 + 5.2 * wide * wide) * power;
      g.flying = 1;
      g.vx = Math.cos(a) * side;
      g.vy = Math.sin(a) * side;
      g.vz = (out ? r.range(3, 7) : r.range(11, 25)) * Math.min(1, 0.35 + power);
    }
    this.sagV -= 7 * power;
    this.live = 1.6;
  }
  refill(): void {
    for (const g of this.at) {
      [g.x, g.y, g.z] = g.home;
      g.flying = 0;
    }
    this.left = 1;
    this.live = 0.1;
    this.dirty = true;
  }
  update(dt: number): void {
    if (this.live <= 0 && !this.dirty) return;
    this.live -= dt;
    let gone = 0;
    this.dirty = false;
    for (const g of this.at) {
      if (g.flying) {
        this.dirty = true;
        g.vz -= 90 * dt;
        g.x += g.vx * dt;
        g.y += g.vy * dt;
        g.z += g.vz * dt;
        const d = Math.hypot(g.x, g.y);
        // it lands on the heap, bounces off the rim, or comes down outside
        const ground =
          d < 0.6
            ? BASE + heapAt(d) * this.left
            : d < 0.8
              ? BASE + 0.08 + (d - 0.6) * 0.9
              : COUNTER + this.floor(g.x, g.y);
        if (g.z <= ground + g.s * 0.6 && g.vz < 0) {
          g.z = ground + g.s * 0.6;
          if (g.vz < -5) {
            g.vz *= -0.24;
            g.vx *= 0.5;
            g.vy *= 0.5;
          } else {
            g.flying = 0;
            g.vx = g.vy = g.vz = 0;
          }
        }
      }
      if (Math.hypot(g.x, g.y) > 0.8) gone++;
    }
    this.left += (1 - (0.45 * gone) / this.at.length - this.left) * Math.min(1, dt * 6);
    this.sagV += (-900 * this.sag - 26 * this.sagV) * dt;
    this.sag += this.sagV * dt;
    this.heap.scale.set(1 - this.sag * 0.4, 1 - this.sag * 0.4, (1 + this.sag) * this.left);
    this.write();
  }
  get spilled(): number {
    return this.at.filter((g) => Math.hypot(g.x, g.y) > 0.8).length;
  }
  private m = new THREE.Matrix4();
  private p = new THREE.Vector3();
  private s = new THREE.Vector3();
  private write(): void {
    this.at.forEach((g, i) =>
      this.grains.setMatrixAt(i, this.m.compose(this.p.set(g.x, g.y, g.z), g.q, this.s.set(g.s, g.s, g.s * 0.85))),
    );
    this.grains.instanceMatrix.needsUpdate = true;
  }
}
/** Inside of the dish, the counter under it, and the shape of the heap from its middle outward. */
const BASE = -0.65,
  COUNTER = -0.67;
const PROFILE = [
  [0.001, 0.335],
  [0.08, 0.33],
  [0.17, 0.3],
  [0.28, 0.235],
  [0.38, 0.165],
  [0.47, 0.105],
  [0.535, 0.065],
  [0.57, 0.03],
] as const;
function heapAt(d: number): number {
  for (let i = 0; i + 1 < PROFILE.length; i++)
    if (d <= PROFILE[i + 1]![0]) {
      const f = (d - PROFILE[i]![0]) / (PROFILE[i + 1]![0] - PROFILE[i]![0]);
      return PROFILE[i]![1] + (PROFILE[i + 1]![1] - PROFILE[i]![1]) * Math.max(0, f);
    }
  return d < 0.6 ? 0.06 : 0.06 + (d - 0.6) * 0.9;
}
