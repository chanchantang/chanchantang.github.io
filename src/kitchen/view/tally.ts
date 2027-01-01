import * as THREE from 'three';
import { COUNTER_Z, type LayoutId } from '../config';
import { pen } from './hand';
import { inKitchen } from './light';

const PLACE: Record<LayoutId, { x: number; y: number; w: number; h: number; rot: number }> = {
  desktop: { x: -7.25, y: -2.3, w: 1.2, h: 0.72, rot: 3 },
  portrait: { x: 2.55, y: -7.25, w: 1.75, h: 1.05, rot: -2 },
};

/** A paper note on the counter with a little knife and the number of cuts so far. */
export class Tally {
  readonly mesh: THREE.Mesh;
  private canvas = document.createElement('canvas');
  private map: THREE.CanvasTexture;
  private hop = 0;
  private size = 1;
  private shown = -1;
  constructor(
    private layout: LayoutId,
    count: number,
  ) {
    const { w, h, x, y, rot } = PLACE[layout];
    this.canvas.width = 360;
    this.canvas.height = Math.round((360 * h) / w);
    this.map = new THREE.CanvasTexture(this.canvas);
    this.map.colorSpace = THREE.SRGBColorSpace;
    this.map.anisotropy = 8;
    this.mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      inKitchen(new THREE.MeshStandardMaterial({ map: this.map, roughness: 0.8, alphaTest: 0.5 })),
    );
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.position.set(x, y, COUNTER_Z + 0.03);
    this.mesh.rotation.z = (rot * Math.PI) / 180;
    this.set(count, false);
  }
  set(n: number, hop = true): void {
    if (n === this.shown) return;
    this.shown = n;
    if (hop) this.hop = 1;
    const c = this.canvas,
      g = c.getContext('2d')!,
      W = c.width,
      H = c.height;
    g.clearRect(0, 0, W, H);
    // paper, torn off along the bottom
    g.beginPath();
    g.moveTo(3, 3);
    g.lineTo(W - 3, 3);
    g.lineTo(W - 3, H - 12);
    for (let i = 1; i <= 18; i++) g.lineTo(W - 3 - ((W - 6) * i) / 18, H - (i % 2 ? 3 : 14));
    g.closePath();
    g.fillStyle = '#f7f5ec';
    g.fill();
    g.fillStyle = '#1f45b8';
    g.fillRect(3, 3, W - 6, 16);
    // the knife from the board, drawn small
    g.save();
    g.translate(W * 0.235, H * 0.53);
    g.rotate(-0.72);
    g.lineJoin = 'round';
    g.beginPath();
    g.moveTo(-20, -19);
    g.lineTo(38, -19);
    g.quadraticCurveTo(66, -15, 74, 13);
    g.lineTo(-20, 13);
    g.closePath();
    g.fillStyle = '#c3d0db';
    g.fill();
    g.lineWidth = 6;
    g.strokeStyle = '#17233f';
    g.stroke();
    g.beginPath();
    g.roundRect(-74, -19, 54, 21, 7);
    g.fillStyle = '#2a54cf';
    g.fill();
    g.stroke();
    g.restore();
    g.fillStyle = g.strokeStyle = '#0a1540';
    pen(g, `× ${n}`, W * 0.7, H * 0.54 + 42, 52, W * 0.5);
    this.map.needsUpdate = true;
  }
  spread(by: number): void {
    if (this.layout === 'desktop') this.mesh.position.x = PLACE.desktop.x - by;
  }
  enlarge(k: number): void {
    this.size = Math.min(k, 1.1);
  }
  /** A small hop for every cut. */
  update(dt: number, still: boolean): void {
    this.hop = still ? 0 : Math.max(0, this.hop - Math.max(0, dt) / 0.22);
    const up = Math.sin(Math.PI * this.hop);
    this.mesh.scale.setScalar(this.size * (1 + 0.1 * up));
    this.mesh.position.z = COUNTER_Z + 0.03 + 0.25 * up;
  }
  dispose(): void {
    this.map.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.geometry.dispose();
  }
}
