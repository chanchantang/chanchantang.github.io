import * as THREE from 'three';
import { beforeAll, expect, it } from 'vitest';
import { Physics } from '../../src/kitchen/physics/world';
import { rotate, type Vec3 } from '../../src/kitchen/math';
import { Random } from '../../src/kitchen/random';
import type { Piece } from '../../src/kitchen/cut/pieces';
import type { SimEvent } from '../../src/kitchen/events';
import { viewDrop } from '../../src/kitchen/thump/heat';
import { geometryOf } from '../../src/kitchen/view/meshes';
import { at, cuttable, make, run } from './bench';

beforeAll(async () => {
  await Physics.load();
});

it('clicks find the food you can see, at 500 points, before and after cutting', () => {
  const k = make(5),
    r = new Random(9);
  let wrong = 0,
    onFood = 0;
  for (let round = 0; round < 2; round++) {
    const group = new THREE.Group(),
      plain = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
    for (const p of k.pieces.values()) {
      const m = new THREE.Mesh(geometryOf(p.solids).geo, plain);
      m.position.set(...p.p);
      m.quaternion.set(...p.q);
      m.userData.food = p.food.id;
      group.add(m);
    }
    group.updateMatrixWorld(true);
    for (let i = 0; i < 250; i++) {
      // from the camera, through a random spot on the board
      const o: Vec3 = [0, 0, 34],
        x = r.range(-6.4, 6.4),
        y = r.range(-3.9, 3.9),
        l = Math.hypot(x, y, 34),
        d: Vec3 = [x / l, y / l, -34 / l];
      const seen = new THREE.Raycaster(new THREE.Vector3(...o), new THREE.Vector3(...d)).intersectObject(group, true)[0]
          ?.object.userData.food as string | undefined,
        hit = k.pick(o, d);
      if (seen) onFood++;
      if ((hit.on === 'food' ? hit.piece.food.id : undefined) !== seen && hit.on !== 'fish') wrong++;
    }
    if (!round)
      for (const f of cuttable) {
        const m = k.middleOf(f.id)!;
        at(k, m[0], m[1]);
        run(k, 2.5);
      }
  }
  expect(onFood).toBeGreaterThan(80);
  expect(wrong).toBe(0);
});

for (const f of cuttable.filter((c) => c.id !== 'scallion'))
  it(`${f.id}: the first cut goes through the click`, () => {
    const k = make(8),
      m = k.middleOf(f.id)!,
      [cx, cy] = [m[0] + 0.12, m[1] + 0.05],
      old = new Set(k.pieces.keys());
    at(k, cx, cy);
    let off = Infinity,
      blade: SimEvent | undefined;
    const plane = k.chop!.planes[0]!,
      through = Math.abs(plane.n[0] * cx + plane.n[1] * cy - plane.d);
    const a = (k.yawFor(k.pick([cx, cy, 30], [0, 0, -1])) * Math.PI) / 180,
      near = (x: number, y: number): number => Math.abs((x - cx) * Math.cos(a) + (y - cy) * Math.sin(a));
    const face = (p: Piece): number => {
      let best = Infinity;
      for (const s of p.solids)
        for (let t = 0; t < s.mat.length; t++)
          if (/Inside|cheese/.test(s.mats[s.mat[t]!]!))
            best = Math.min(
              best,
              Math.max(
                ...[0, 1, 2].map((c) => {
                  const v = s.tri[t * 3 + c]! * 3,
                    q = rotate(p.q, [s.pos[v]!, s.pos[v + 1]!, s.pos[v + 2]!]);
                  return near(q[0] + p.p[0], q[1] + p.p[1]);
                }),
              ),
            );
      return best;
    };
    for (let i = 0; i < 120 && !blade; i++) {
      k.step();
      blade ??= k.events.splice(0).find((e) => e.type === 'contact');
      // the food parts as the edge goes in, a moment before the blade reaches the board
      if (off === Infinity) for (const p of k.piecesOf(f.id)) if (!old.has(p.id)) off = Math.min(off, face(p));
    }
    if (blade?.type === 'contact') expect(near(blade.x, blade.y)).toBeLessThan(0.02);
    expect(blade).toBeDefined();
    expect(through).toBeLessThan(0.02); // 2 px at 1600 x 1000
    expect(off).toBeLessThan(0.1); // and the fresh face is there, already sliding apart
  });

it('cut sounds are asked for at the moment the blade lands', () => {
  for (const f of cuttable) {
    const k = make(4),
      m = k.middleOf(f.id)!;
    at(k, m[0], m[1]);
    const pressed = k.time;
    let due = -1,
      landed = -1;
    run(k, 1, () => {
      for (const e of k.events.splice(0)) {
        if (e.type === 'swing' && due < 0) due = pressed + e.hits[0]!;
        if (e.type === 'contact' && landed < 0) landed = k.time;
      }
    });
    expect(due).toBeGreaterThan(0);
    expect(Math.abs(due - landed)).toBeLessThan(0.017);
  }
});

it('five cuts 0.2 s apart reach at least 90% of full shake', () => {
  const k = make();
  let heat = 0,
    drop = 0;
  for (let i = 0; i < 5; i++) {
    at(k, -1.6, 0.3);
    run(k, 0.2, () => {
      for (const w of k.waves) heat = Math.max(heat, w.heat);
      drop = Math.max(drop, viewDrop(k.waves, k.time));
    });
  }
  expect(heat).toBeGreaterThanOrEqual(0.9);
  expect(drop).toBeGreaterThan(0.4);
});
