import * as THREE from 'three';
import { beforeEach, describe, expect, it } from 'vitest';
import { Changes } from '../../src/kitchen/view/changes';

const box = (): THREE.Mesh => new THREE.Mesh(new THREE.BoxGeometry());
let scene: THREE.Scene, food: THREE.Mesh, changes: Changes;
const look = (): { moved: boolean; sun: boolean; contact: boolean } => {
  changes.sun = changes.contact = false;
  scene.updateMatrixWorld();
  const moved = changes.look(scene);
  return { moved, sun: changes.sun, contact: changes.contact };
};
const ALL = { moved: true, sun: true, contact: true },
  NONE = { moved: false, sun: false, contact: false };

beforeEach(() => {
  scene = new THREE.Scene();
  food = box();
  food.castShadow = true;
  scene.add(food);
  changes = new Changes();
  look();
});
describe('noticing what needs new shadows', () => {
  it('asks for everything at first, and for nothing while all stands still', () => {
    expect(new Changes()).toMatchObject({ sun: true, contact: true });
    expect(look()).toEqual(NONE);
  });
  it('sees a thing move, turn, or be moved by what holds it', () => {
    food.position.x = 0.01;
    expect(look()).toEqual(ALL);
    food.rotation.z = 0.01;
    expect(look()).toEqual(ALL);
    scene.position.y = 0.01;
    expect(look()).toEqual(ALL);
    expect(look()).toEqual(NONE);
  });
  it('adds up a movement too slow to see in one frame', () => {
    let asked = 0;
    for (let i = 0; i < 100; i++) {
      food.position.x += 0.00002;
      if (look().moved) asked++;
    }
    expect(asked).toBeGreaterThan(10);
  });
  it('sees things come, go and be hidden', () => {
    const other = box();
    other.castShadow = true;
    scene.add(other);
    expect(look()).toEqual(ALL);
    other.visible = false;
    expect(look()).toEqual(ALL);
    other.visible = true;
    expect(look()).toEqual(ALL);
    scene.remove(other);
    expect(look()).toEqual(ALL);
  });
  it('sees corners move, unless the mesh says it is not worth it', () => {
    const p = food.geometry.getAttribute('position');
    p.needsUpdate = true;
    expect(look()).toEqual(ALL);
    food.userData.shape = 1;
    look();
    p.needsUpdate = true;
    expect(look()).toEqual(NONE);
    food.userData.shape = 2;
    expect(look()).toEqual(ALL);
  });
  it('sees a crowd of copies change, but not an empty one', () => {
    const drops = new THREE.InstancedMesh(new THREE.BoxGeometry(), undefined, 4);
    drops.castShadow = true;
    drops.count = 0;
    scene.add(drops);
    look();
    drops.instanceMatrix.needsUpdate = true;
    expect(look()).toEqual(NONE);
    drops.count = 2;
    expect(look()).toEqual(ALL);
  });
  it('only asks for the shadows a thing takes part in', () => {
    const paper = box(); // on a layer of its own: no soft line under it, and no shadow
    paper.layers.set(1);
    scene.add(paper);
    expect(look()).toEqual(NONE);
    paper.castShadow = true;
    expect(look()).toEqual({ moved: true, sun: true, contact: false });
  });
});
