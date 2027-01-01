import * as THREE from 'three';
import { CAMERA_Z } from '../config';
import type { Grip } from '../knife/chop';
import { SIZE, TIP } from '../knife/shape';
import type { Models } from '../models';
import type { Materials } from './materials';
import { meshOf } from './meshes';

const R = Math.PI / 180;

/** The knife. Its edge, not its middle, is what sits on the pointer. */
export class KnifeView {
  readonly mesh = new THREE.Group();
  private metal: THREE.MeshPhysicalMaterial[] = [];
  private m = new THREE.Matrix4();
  private t = new THREE.Matrix4();
  private edge = new THREE.Vector3();
  constructor(models: Models, materials: Materials) {
    for (const s of models.knife!)
      this.mesh.add(meshOf([s], materials, s.mats[0] === 'steel' ? (x, y) => [x / 1.15, (y + 1.95) / 4.3] : undefined));
    this.metal = ['steel', 'brass'].map((n) => materials.get(n) as THREE.MeshPhysicalMaterial);
    this.mesh.matrixAutoUpdate = false;
  }
  private turn(g: Grip): THREE.Matrix4 {
    const { m, t } = this;
    m.makeRotationZ(g.yaw * R);
    m.multiply(t.makeTranslation(0, TIP, 0));
    m.multiply(t.makeRotationX(-g.pitch * R));
    m.multiply(t.makeTranslation(0, -TIP, 0));
    m.multiply(t.makeRotationY(-g.roll * R));
    m.multiply(t.makeScale(SIZE, SIZE, SIZE));
    return m;
  }
  /** Height of the middle of the edge for a grip. */
  heightOf(g: Grip): number {
    this.edge.set(0.05, 0, 0).applyMatrix4(this.turn(g));
    return g.lift + this.edge.z;
  }
  /** Puts the middle of the edge at a point in the kitchen. */
  place(g: Grip, x: number, y: number): void {
    const m = this.turn(g);
    this.edge.set(0.05, 0, 0).applyMatrix4(m);
    const a = g.yaw * R;
    m.elements[12] = m.elements[12]! + x - this.edge.x - Math.sin(a) * g.push;
    m.elements[13] = m.elements[13]! + y - this.edge.y + Math.cos(a) * g.push;
    m.elements[14] = m.elements[14]! + g.lift;
    // reflections slide along the blade as the hand moves
    for (const s of this.metal) s.envMapRotation.set(y * 0.05, x * 0.05, x * 0.16 + y * 0.09);
    this.mesh.matrix.copy(m);
    this.mesh.matrixWorldNeedsUpdate = true;
  }
}
/** Point at a given height that the eye sees at the same place on screen as (x, y) at height 0. */
export const seen = (x: number, y: number, z: number): [number, number] => [
  (x * (CAMERA_Z - z)) / CAMERA_Z,
  (y * (CAMERA_Z - z)) / CAMERA_Z,
];
