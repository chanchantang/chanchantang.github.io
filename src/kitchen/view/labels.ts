import * as THREE from 'three';
import { moved as movedTo, sideOf, type Crack, type Half } from '../board';
import { BOARD, COUNTER_Z, type LayoutId } from '../config';
import { INGREDIENTS } from '../ingredients/registry';
import type { FoodId } from '../ingredients/types';
import { clamp, smooth } from '../math';
import type { Kitchen } from '../sim';
import { pen } from './hand';
import { inKitchen } from './light';

export type PropId = 'radio' | 'bowl';
const PALE = '#cfe3f1',
  HOT = '#17359a',
  INK = '#0a1540';
interface Strip {
  mesh: THREE.Mesh;
  x: number;
  y: number;
  z: number;
  rot: number;
  curl: number;
  want: number;
  flat: Float32Array;
  w: number;
  normal: THREE.Material;
  hot: THREE.Material;
  move: { x: number; y: number; t: number; fromX: number; fromY: number } | null;
  quiet: number;
}
const PROPS: Record<LayoutId, Record<PropId, { x: number; y: number; w: number; rot: number; h: number }>> = {
  desktop: {
    radio: { x: -7.25, y: 0.28, w: 1.12, rot: 3, h: 0.35 },
    bowl: { x: 7.26, y: 2.16, w: 1.18, rot: -3, h: 0.34 },
  },
  portrait: {
    radio: { x: -2.35, y: -8.16, w: 2.0, rot: 2, h: 0.5 },
    bowl: { x: 2.75, y: 6.62, w: 2.0, rot: -3, h: 0.5 },
  },
};

/** Strips of tape with handwriting on them. They lie in the kitchen, so the knife and food pass over them. */
export class Labels {
  readonly group = new THREE.Group();
  readonly food = new Map<FoodId, Strip>();
  readonly props = new Map<PropId, Strip>();
  constructor(
    private layout: LayoutId,
    propText: Record<PropId, string>,
  ) {
    const tall = layout === 'portrait';
    for (const f of INGREDIENTS)
      if (f.label && f.tape) {
        const t = f.tape[layout];
        this.food.set(f.id, this.strip(f.label, t.x, t.y, 0.014, t.w, tall ? 0.58 : 0.4, t.rot, tall ? 0.37 : 0.23));
      }
    for (const id of ['radio', 'bowl'] as const) {
      const t = PROPS[layout][id];
      this.props.set(id, this.strip(propText[id], t.x, t.y, COUNTER_Z + 0.03, t.w, t.h, t.rot, tall ? 0.34 : 0.2));
    }
  }
  /** Makes the tape bigger when the whole kitchen is small, so the writing stays readable. */
  enlarge(k: number, props: number): void {
    this.size = k;
    this.propSize = props;
    for (const s of this.food.values()) s.mesh.scale.set(k, k, 1);
    for (const s of this.props.values()) s.mesh.scale.set(props, props, 1);
  }
  /** The labels of things beside the board move outward with them. */
  spread(by: number): void {
    if (this.layout === 'desktop')
      for (const [id, s] of this.props) {
        const x = PROPS.desktop[id].x;
        s.x = x + Math.sign(x) * by;
      }
  }
  /** the board under the tape has come apart: which halves, and how far they have moved so far */
  torn: { crack: Crack; halves: Half[]; k: number } | null = null;
  private size = 1;
  private propSize = 1;
  private strip(text: string, x: number, y: number, z: number, w: number, h: number, rot: number, size: number): Strip {
    const g = new THREE.PlaneGeometry(w, h, 24, 1),
      p = g.getAttribute('position') as THREE.BufferAttribute,
      a = p.array as Float32Array;
    let s = Math.abs(x * 91 + y * 37) + 1;
    const rnd = (): number => {
      s = (s * 16807) % 2147483647;
      return s / 2147483647;
    };
    for (let i = 0; i < a.length; i += 3)
      if (Math.abs(Math.abs(a[i]!) - w / 2) < 1e-4) a[i] = a[i]! + (rnd() - 0.5) * 0.05;
    const normal = this.paint(text, w, h, size, PALE, INK),
      hot = this.paint(text, w, h, size, HOT, '#ffffff'),
      mesh = new THREE.Mesh(g, normal);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.position.set(x, y, z);
    mesh.rotation.z = (rot * Math.PI) / 180;
    this.group.add(mesh);
    return { mesh, x, y, z, rot, curl: 0.03, want: 0.03, flat: a.slice(), w, normal, hot, move: null, quiet: 0 };
  }
  private paint(text: string, w: number, h: number, size: number, tape: string, ink: string): THREE.Material {
    const k = this.layout === 'portrait' ? 200 : 260,
      // the papers beside the board are smaller, so their words may fill a little more of them
      fill = h > (this.layout === 'portrait' ? 0.5 : 0.35) ? 0.8 : 0.86,
      c = document.createElement('canvas');
    c.width = Math.ceil(w * k);
    c.height = Math.ceil(h * k);
    const g = c.getContext('2d')!;
    // torn, not cut: both short ends are ragged
    g.beginPath();
    g.moveTo(4, 0);
    g.lineTo(c.width - 4, 0);
    for (let i = 1; i <= 7; i++)
      g.lineTo(c.width - (i % 2 ? 13 : 3) * (0.6 + 0.4 * Math.sin(i * 5 + w * 9)), (c.height * i) / 7);
    g.lineTo(4, c.height);
    for (let i = 6; i >= 0; i--) g.lineTo((i % 2 ? 13 : 3) * (0.6 + 0.4 * Math.cos(i * 4 + w * 7)), (c.height * i) / 7);
    g.fillStyle = tape;
    g.fill();
    g.fillStyle = g.strokeStyle = ink;
    // small enough to leave paper showing all around, with room for the tail of a y
    const px = Math.min(size * 0.62, h * 0.37) * fill * k,
      y = c.height / 2 + px * 0.82;
    const got = pen(g, text, c.width / 2, y, px, (w - 0.22) * k, k * 0.022);
    c.dataset.letters = String(got || px); // for the tests: how high a small letter is
    if (!got) {
      g.textAlign = 'center';
      g.font = `${size * k}px "Segoe Print", cursive`;
      g.fillText(text, c.width / 2, y, (w - 0.12) * k);
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    t.generateMipmaps = true;
    return inKitchen(
      new THREE.MeshStandardMaterial({ map: t, roughness: 0.72, side: THREE.DoubleSide, alphaTest: 0.5 }),
    );
  }
  /** Changes a prop's words, such as "Sound on" to "Sound off". */
  rename(id: PropId, text: string): void {
    const s = this.props.get(id)!,
      t = PROPS[this.layout][id],
      tall = this.layout === 'portrait';
    const was = s.normal === s.mesh.material;
    this.drop(s.normal);
    this.drop(s.hot);
    s.normal = this.paint(text, t.w, t.h, tall ? 0.34 : 0.2, PALE, INK);
    s.hot = this.paint(text, t.w, t.h, tall ? 0.34 : 0.2, HOT, '#ffffff');
    s.mesh.material = was ? s.normal : s.hot;
  }
  private drop(m: THREE.Material): void {
    (m as THREE.MeshStandardMaterial).map?.dispose();
    m.dispose();
  }
  highlight(food: FoodId | null, prop: PropId | null): void {
    for (const [m, id] of [
      [this.food, food],
      [this.props, prop],
    ] as const)
      for (const [k, s] of m as Map<string, Strip>) {
        const on = k === id;
        s.mesh.material = on ? s.hot : s.normal;
        s.want = on ? 0.16 : 0.03;
      }
  }
  private touches(s: Strip, size: number, x: number, y: number, half: number): boolean {
    const r = (-s.rot * Math.PI) / 180,
      dx = x - s.x,
      dy = y - s.y;
    return (
      Math.abs(dx * Math.cos(r) - dy * Math.sin(r)) < (size * s.w) / 2 + 0.04 &&
      Math.abs(dx * Math.sin(r) + dy * Math.cos(r)) < half * size
    );
  }
  /** Which food label a point on the board touches. */
  at(x: number, y: number): FoodId | null {
    for (const [id, s] of this.food)
      if (this.touches(s, this.size, x, y, this.layout === 'portrait' ? 0.45 : 0.24)) return id;
    return null;
  }
  /** Which prop label a point on the counter touches. */
  propAt(x: number, y: number): PropId | null {
    for (const [id, s] of this.props)
      if (this.touches(s, this.propSize, x, y, this.layout === 'portrait' ? 0.42 : 0.22)) return id;
    return null;
  }
  update(dt: number, kitchen: Kitchen): void {
    for (const s of [...this.food.values(), ...this.props.values()]) {
      const { torn } = this,
        half = torn && s.z > 0 ? torn.halves.find((h) => h.side === sideOf(torn.crack, s.x, s.y)) : null,
        [x, y] = half ? movedTo(half, s.x, s.y, torn!.k) : [s.x, s.y];
      s.curl += (s.want - s.curl) * Math.min(1, dt * 16);
      let lift = 0;
      if (s.move) {
        s.move.t += dt / 0.5;
        const u = Math.min(1, s.move.t),
          e = smooth(u);
        s.x = s.move.fromX + (s.move.x - s.move.fromX) * e;
        s.y = s.move.fromY + (s.move.y - s.move.fromY) * e;
        lift = Math.sin(Math.PI * u) * 0.8;
        if (u >= 1) s.move = null;
      }
      s.mesh.position.set(x, y, s.z + lift);
      const p = s.mesh.geometry.getAttribute('position') as THREE.BufferAttribute,
        a = p.array as Float32Array;
      let moved = false;
      for (let i = 0; i < a.length; i += 3) {
        const u = s.flat[i]! / s.w + 0.5,
          z = (s.curl + lift * 0.3) * Math.max(0, (u - 0.6) / 0.4) ** 2;
        if (Math.abs(a[i + 2]! - z) > 1e-4) {
          a[i + 2] = z;
          moved = true;
        }
      }
      if (moved) {
        p.needsUpdate = true;
        s.mesh.geometry.computeVertexNormals();
      }
    }
    // tape follows food that ends up far away, once everything is lying still
    for (const f of INGREDIENTS) {
      const s = this.food.get(f.id);
      if (!s || s.move) continue;
      const list = kitchen.piecesOf(f.id);
      if (!list.length) continue;
      const home = f.place[this.layout],
        tape = f.tape![this.layout];
      let x = 0,
        y = 0,
        m = 0;
      for (const p of list) {
        const v = p.radius ** 3;
        x += p.p[0] * v;
        y += p.p[1] * v;
        m += v;
      }
      x /= m;
      y /= m;
      const off = Math.hypot(x - home.x, y - home.y) > 1.5,
        [bw, bh] = BOARD[this.layout],
        tx = off ? clamp(x + tape.x - home.x, -bw / 2 + s.w / 2 + 0.1, bw / 2 - s.w / 2 - 0.1) : tape.x,
        ty = off ? clamp(y + tape.y - home.y, -bh / 2 + 0.35, bh / 2 - 0.35) : tape.y;
      if (Math.hypot(tx - s.x, ty - s.y) > (off ? 0.9 : 0.05) && !kitchen.chopping) {
        s.quiet += dt;
        if (s.quiet > 0.7) {
          s.quiet = 0;
          s.move = { x: tx, y: ty, t: 0, fromX: s.x, fromY: s.y };
        }
      } else s.quiet = 0;
    }
  }
  dispose(): void {
    for (const s of [...this.food.values(), ...this.props.values()]) {
      this.drop(s.normal);
      this.drop(s.hot);
      s.mesh.geometry.dispose();
    }
  }
}
