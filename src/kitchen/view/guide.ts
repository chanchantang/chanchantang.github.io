import * as THREE from 'three';
import type { Vec3 } from '../math';

/** Chalk dashes lying on the food, exactly where the blade will pass. */
export class Guide {
  readonly mesh: THREE.Mesh;
  private a = new Float32Array(64 * 18);
  constructor() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.a, 3));
    this.mesh = new THREE.Mesh(
      g,
      new THREE.MeshBasicMaterial({
        color: '#ffffff',
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -8,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }
  hide(): void {
    this.mesh.visible = false;
  }
  show(lines: [Vec3, Vec3][], n: Vec3): void {
    const b: Vec3 = [-n[1], n[0], 0],
      BIN = 0.05,
      top = new Map<number, Vec3>();
    for (const [p, q] of lines)
      for (let k = 0; k <= 4; k++) {
        const x: Vec3 = [
            p[0] + ((q[0] - p[0]) * k) / 4,
            p[1] + ((q[1] - p[1]) * k) / 4,
            p[2] + ((q[2] - p[2]) * k) / 4,
          ],
          i = Math.round((x[0] * b[0] + x[1] * b[1]) / BIN),
          t = top.get(i);
        if (!t || x[2] > t[2]) top.set(i, x);
      }
    const all = [...top.keys()].sort((x, y) => x - y),
      ids: number[] = [];
    let o = 0;
    // only lines long enough to read as a line: specks on small pieces are noise
    for (let k = 0, from = 0; k < all.length; k++)
      if (
        k === all.length - 1 ||
        all[k + 1]! - all[k]! > 2 ||
        Math.abs(top.get(all[k + 1]!)![2] - top.get(all[k]!)![2]) > 0.2
      ) {
        if (k - from >= 8) ids.push(...all.slice(from, k + 1));
        from = k + 1;
      }
    const w = 0.021;
    for (const i of ids) {
      if (((i % 6) + 6) % 6 > 3) continue;
      const p = top.get(i)!,
        q = top.get(i + 1);
      if (!q || o + 18 > this.a.length) continue;
      if (Math.abs(p[2] - q[2]) > 0.2) continue;
      const lift = 0.022,
        v = (r: Vec3, s: number): number[] => [r[0] + n[0] * (s * w - 0.02), r[1] + n[1] * (s * w - 0.02), r[2] + lift];
      for (const t of [v(p, -1), v(p, 1), v(q, 1), v(p, -1), v(q, 1), v(q, -1)]) {
        this.a.set(t, o);
        o += 3;
      }
    }
    this.mesh.geometry.setDrawRange(0, o / 3);
    (this.mesh.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    this.mesh.visible = o > 0;
  }
}
