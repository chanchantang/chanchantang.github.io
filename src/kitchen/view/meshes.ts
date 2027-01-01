import * as THREE from 'three';
import type { Solid } from '../cut/solid';
import type { Piece } from '../cut/pieces';
import type { Skin } from '../fish/pose';
import { lerp, nlerp, type Quat, type Vec3 } from '../math';
import { SWEEP, type Kitchen } from '../sim';
import { addGrain } from './grain';
import type { Materials } from './materials';

/** Joins solids into one drawable, with one group per material. */
export function geometryOf(
  solids: Solid[],
  fallbackUv?: (x: number, y: number, z: number) => [number, number],
): { geo: THREE.BufferGeometry; mats: string[]; order: [number, number][] } {
  const by = new Map<string, [number, number][]>();
  solids.forEach((s, i) => {
    for (let t = 0; t < s.mat.length; t++) {
      const n = s.mats[s.mat[t]!]!;
      let l = by.get(n);
      if (!l) by.set(n, (l = []));
      l.push([i, t]);
    }
  });
  const total = solids.reduce((a, s) => a + s.mat.length, 0),
    pos = new Float32Array(total * 9),
    nor = new Float32Array(total * 9),
    uv = new Float32Array(total * 6),
    tinted = solids.some((s) => s.col),
    col = tinted ? new Float32Array(total * 9).fill(1) : null,
    geo = new THREE.BufferGeometry(),
    order: [number, number][] = [],
    mats: string[] = [];
  let at = 0;
  for (const [name, list] of by) {
    geo.addGroup(at * 3, list.length * 3, mats.length);
    mats.push(name);
    for (const [i, t] of list) {
      const s = solids[i]!;
      order.push([i, t]);
      for (let k = 0; k < 3; k++) {
        const c = t * 3 + k,
          v = s.tri[c]! * 3,
          o = at * 3 + k;
        for (let e = 0; e < 3; e++) {
          pos[o * 3 + e] = s.pos[v + e]!;
          nor[o * 3 + e] = s.nor[c * 3 + e]!;
          if (col && s.col) col[o * 3 + e] = s.col[c * 3 + e]!;
        }
        const q = fallbackUv?.(s.pos[v]!, s.pos[v + 1]!, s.pos[v + 2]!);
        uv[o * 2] = q ? q[0] : s.uv[c * 2]!;
        uv[o * 2 + 1] = q ? q[1] : s.uv[c * 2 + 1]!;
      }
      at++;
    }
  }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  if (col) geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return { geo, mats, order };
}
export function meshOf(solids: Solid[], materials: Materials, uv?: Parameters<typeof geometryOf>[1]): THREE.Mesh {
  const { geo, mats } = geometryOf(solids, uv),
    m = new THREE.Mesh(geo, mats.length === 1 ? materials.get(mats[0]!) : mats.map((n) => materials.get(n)));
  m.castShadow = m.receiveShadow = true;
  return m;
}

/** Keeps one drawing per loose piece, and the bending fish, in step with the simulation. */
export class FoodView {
  readonly group = new THREE.Group();
  private meshes = new Map<number, THREE.Mesh>();
  private fishMesh: THREE.Mesh | null = null;
  private fishOrder: [number, number][] = [];
  private fishOf: unknown = null;
  /** how the fish's skin stood when it was last copied */
  private fishSeen = { bent: -1, breathed: -1 };
  /** piece id -> raised amount, for hovering */
  lift = new Map<number, number>();
  /** 1 at the start of the food-drop, 0 once everything has landed */
  constructor(
    private kitchen: Kitchen,
    private materials: Materials,
  ) {}

  sync(alpha: number, arrive: (food: string) => number): void {
    const k = this.kitchen;
    for (const [id, m] of this.meshes)
      if (!k.pieces.has(id) && !k.swept.has(id)) {
        this.group.remove(m);
        m.geometry.dispose();
        this.meshes.delete(id);
      }
    for (const p of k.pieces.values()) {
      let m = this.meshes.get(p.id);
      if (!m) {
        const { geo, mats, order } = geometryOf(p.solids);
        if (mats.includes(p.food.inside.material)) addGrain(geo, order, p);
        m = new THREE.Mesh(
          geo,
          mats.length === 1 ? this.materials.get(mats[0]!) : mats.map((n) => this.materials.get(n)),
        );
        m.castShadow = m.receiveShadow = true;
        this.meshes.set(p.id, m);
        this.group.add(m);
      }
      this.pose(m, p, alpha);
      m.position.z += (this.lift.get(p.id) ?? 0) + arrive(p.food.id);
    }
    for (const p of k.swept.values()) {
      const m = this.meshes.get(p.id);
      if (m) {
        this.pose(m, p, 1);
        m.scale.setScalar(Math.max(0.001, 1 - (k.time - p.gone!) / SWEEP));
      }
    }
    const f = k.fish;
    if (this.fishOf !== f) {
      if (this.fishMesh) {
        this.group.remove(this.fishMesh);
        this.fishMesh.geometry.dispose();
        this.fishMesh = null;
      }
      this.fishOf = f;
      if (f) {
        const g = geometryOf(f.skin.solids);
        this.fishOrder = g.order;
        this.fishMesh = new THREE.Mesh(
          g.geo,
          g.mats.map((n) => this.materials.get(n)),
        );
        this.fishMesh.castShadow = this.fishMesh.receiveShadow = true;
        this.fishMesh.frustumCulled = false;
        this.group.add(this.fishMesh);
        this.fishSeen = { bent: -1, breathed: -1 };
      }
    }
    if (f && this.fishMesh) {
      f.skin.update(f.pose);
      this.follow(f.skin, this.fishMesh);
      this.pose(this.fishMesh, f, alpha);
      this.fishMesh.position.z += arrive('fish');
    }
  }
  /** Hands the fish's new shape to the graphics card: nothing if it is the same, and no normals if it only breathes. */
  private follow(skin: Skin, mesh: THREE.Mesh): void {
    const { bent, breathed } = this.fishSeen;
    if (skin.bent === bent && skin.breathed === breathed) return;
    const turned = skin.bent !== bent;
    this.fishSeen = { bent: skin.bent, breathed: skin.breathed };
    mesh.userData.shape = skin.bent; // the breath is too slight to draw the shadow again for
    const P = mesh.geometry.getAttribute('position') as THREE.BufferAttribute,
      N = mesh.geometry.getAttribute('normal') as THREE.BufferAttribute,
      pa = P.array as Float32Array,
      na = N.array as Float32Array;
    let o = 0;
    for (const [i, t] of this.fishOrder) {
      const s = skin.solids[i]!;
      for (let c = t * 3; c < t * 3 + 3; c++, o += 3) {
        const v = s.tri[c]! * 3;
        pa[o] = s.pos[v]!;
        pa[o + 1] = s.pos[v + 1]!;
        pa[o + 2] = s.pos[v + 2]!;
        if (!turned) continue;
        na[o] = s.nor[c * 3]!;
        na[o + 1] = s.nor[c * 3 + 1]!;
        na[o + 2] = s.nor[c * 3 + 2]!;
      }
    }
    P.needsUpdate = true;
    if (turned) N.needsUpdate = true;
  }
  private pose(m: THREE.Mesh, b: { p: Vec3; q: Quat; p0: Vec3; q0: Quat }, a: number): void {
    m.position.set(lerp(b.p0[0], b.p[0], a), lerp(b.p0[1], b.p[1], a), lerp(b.p0[2], b.p[2], a));
    const q = nlerp(b.q0, b.q, a);
    m.quaternion.set(q[0], q[1], q[2], q[3]);
  }
  /** Skin gives way under the blade just before it is cut. */
  dent(piece: Piece, n: Vec3, d: number, depth: number): void {
    const m = this.meshes.get(piece.id);
    if (!m) return;
    const attr = m.geometry.getAttribute('position') as THREE.BufferAttribute,
      a = attr.array as Float32Array;
    let base = m.userData.flat as Float32Array | undefined;
    if (!base) m.userData.flat = base = a.slice();
    const inv = new THREE.Quaternion(...piece.q).invert(),
      ln = new THREE.Vector3(...n).applyQuaternion(inv),
      up = new THREE.Vector3(0, 0, 1).applyQuaternion(inv),
      off = d - (n[0] * piece.p[0] + n[1] * piece.p[1] + n[2] * piece.p[2]);
    for (let i = 0; i < a.length; i += 3) {
      const x = base[i]!,
        y = base[i + 1]!,
        z = base[i + 2]!,
        h = x * up.x + y * up.y + z * up.z,
        e = (x * ln.x + y * ln.y + z * ln.z - off) / 0.24,
        k = h > 0 ? depth * Math.exp(-e * e) * Math.min(1, h * 2.2) : 0;
      a[i] = x - up.x * k;
      a[i + 1] = y - up.y * k;
      a[i + 2] = z - up.z * k;
    }
    attr.needsUpdate = true;
  }
  clear(): void {
    if (this.fishMesh) {
      this.group.remove(this.fishMesh);
      this.fishMesh.geometry.dispose();
      this.fishMesh = null;
    }
    this.fishOf = null;
    for (const m of this.meshes.values()) {
      this.group.remove(m);
      m.geometry.dispose();
    }
    this.meshes.clear();
    this.lift.clear();
  }
  get count(): number {
    return this.meshes.size;
  }
}
