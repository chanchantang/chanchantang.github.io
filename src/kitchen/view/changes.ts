import * as THREE from 'three';

interface Seen {
  place: Float64Array;
  shape: number;
  turn: number;
  /** whether it is part of the sun's shadows, and of the soft dark line under things */
  sun: boolean;
  contact: boolean;
}
/** A hundredth of a screen pixel. */
const SAME = 1e-4;

/**
 * Notices whether anything that casts a shadow stands differently from before. Shadows are drawn from the same scene as the picture,
 * so as long as nothing moves, the ones from last time are still right.
 *
 * It looks at the scene itself, so things added to the kitchen later are covered without having to report anything. A mesh whose corners
 * move without this being worth a new shadow, like the breathing fish, says so with `userData.shape`.
 */
export class Changes {
  /** these have to be drawn again. Whoever does so sets them back. */
  sun = true;
  contact = true;
  private seen = new Map<THREE.Mesh, Seen>();
  private turn = 0;

  /** Everything has to be drawn again, whatever it looks like: a new size, a new board, or graphics that were lost. */
  all(): void {
    this.sun = this.contact = true;
  }
  /** Compares the scene with last time. Returns whether anything stands differently. Expects every `matrixWorld` to be up to date. */
  look(scene: THREE.Scene): boolean {
    this.turn++;
    let moved = false;
    scene.traverseVisible((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const sun = o.castShadow,
        contact = o.layers.isEnabled(0);
      if ((sun || contact) && this.differs(o, sun, contact)) {
        moved = true;
        this.sun ||= sun;
        this.contact ||= contact;
      }
    });
    for (const [o, s] of this.seen)
      if (s.turn !== this.turn) {
        this.seen.delete(o);
        moved = true;
        this.sun ||= s.sun;
        this.contact ||= s.contact;
      }
    return moved;
  }
  private differs(o: THREE.Mesh, sun: boolean, contact: boolean): boolean {
    const now = o.matrixWorld.elements,
      shape = shapeOf(o),
      was = this.seen.get(o);
    if (!was) {
      this.seen.set(o, { place: Float64Array.from(now), shape, turn: this.turn, sun, contact });
      return true;
    }
    was.turn = this.turn;
    let same = was.shape === shape;
    for (let i = 0; same && i < 16; i++) same = Math.abs(now[i]! - was.place[i]!) < SAME;
    if (same) return false;
    was.shape = shape;
    was.place.set(now);
    return true;
  }
}
/** A number that is different whenever the corners, or the places of a crowd of copies, were changed. */
function shapeOf(o: THREE.Mesh): number {
  if (o instanceof THREE.InstancedMesh) return o.count ? o.instanceMatrix.version : -1;
  return (
    (o.userData.shape as number | undefined) ?? (o.geometry.getAttribute('position') as THREE.BufferAttribute).version
  );
}
