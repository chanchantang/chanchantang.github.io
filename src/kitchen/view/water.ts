import * as THREE from 'three';
import { SUN } from '../config';
import type { Spray } from '../fish/fish';
import type { Vec3 } from '../math';
import { Random } from '../random';

interface Drop {
  p: Vec3;
  v: Vec3;
  r: number;
  small: boolean;
}
interface Puddle {
  p: Vec3;
  r: number;
  age: number;
  turn: number;
  wide: number;
}
// together never more than 60, so it stays sparse however fast someone clicks
const FLYING = 34,
  LYING = 26,
  GRAVITY = 80;
/** A splat spreads, draws back into a bead, then soaks away. Seconds. */
const SPREAD = 0.07,
  SETTLE = 0.2,
  STAY = 0.55,
  GONE = 1.5;

/** Water from the fish: drops with a round head and a thin tail that fly in arcs, and the small beads they leave behind. */
export class Water {
  readonly group = new THREE.Group();
  private drops: Drop[] = [];
  private puddles: Puddle[] = [];
  private rng = new Random(41);
  private air: THREE.InstancedMesh;
  private floor: THREE.InstancedMesh;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private s = new THREE.Vector3();
  private o = new THREE.Vector3();
  private z = new THREE.Vector3(0, 0, 1);
  private d = new THREE.Vector3();
  /** `height` is how high things stand at a place: the board, the counter or food; `level` is only the board or counter. */
  constructor(
    private height: (x: number, y: number) => number,
    private level: (x: number, y: number) => number,
  ) {
    this.air = new THREE.InstancedMesh(tear(), waterMaterial(), FLYING);
    this.floor = new THREE.InstancedMesh(bead(), waterMaterial(), LYING);
    for (const k of [this.air, this.floor]) {
      k.frustumCulled = false;
      k.count = 0;
      this.group.add(k);
    }
    this.air.castShadow = true;
  }
  get count(): number {
    return this.drops.length + this.puddles.length;
  }
  add({ p, v, r }: Spray, small = false): void {
    if (this.drops.length < FLYING) this.drops.push({ p: [...p], v: [...v], r, small });
  }
  update(dt: number): void {
    if (!this.count) {
      this.air.count = this.floor.count = 0;
      return;
    }
    const r = this.rng,
      stay: Drop[] = [];
    for (const d of this.drops) {
      d.v[2] -= GRAVITY * dt;
      for (let k = 0; k < 3; k++) d.p[k] = d.p[k]! + d.v[k]! * dt;
      const [x, y, z] = d.p,
        floor = this.level(x, y);
      if (d.v[2] > 0 || z > 2.6 || z > Math.max(floor, this.height(x, y)) + d.r * 0.4) {
        stay.push(d);
        continue;
      }
      // a big drop throws up a few tiny ones as it bursts
      if (!d.small && d.r > 0.055)
        for (let i = 0, a = r.range(0, 6.28); i < 3; i++)
          stay.push({
            p: [x, y, z + 0.05],
            v: [
              Math.cos(a + i * 2.1) * r.range(1.4, 2.8) + d.v[0] * 0.15,
              Math.sin(a + i * 2.1) * r.range(1.4, 2.8) + d.v[1] * 0.15,
              r.range(5, 8),
            ],
            r: d.r * r.range(0.26, 0.38),
            small: true,
          });
      if (z < floor + 0.15) {
        this.puddles.push({
          p: [x, y, floor + 0.004],
          r: d.r,
          age: 0,
          turn: Math.atan2(d.v[1], d.v[0]),
          wide: 1 + Math.min(0.5, Math.hypot(d.v[0], d.v[1]) * 0.05),
        });
        if (this.puddles.length > LYING) this.puddles.shift();
      }
    }
    this.drops = stay.slice(0, FLYING);
    for (const w of this.puddles) w.age += dt;
    this.puddles = this.puddles.filter((w) => w.age < GONE);
    this.write();
  }
  private write(): void {
    this.drops.forEach((d, i) => {
      const speed = Math.hypot(...d.v),
        long = Math.min(1.15, 0.34 + speed * 0.045),
        thin = 1 / Math.sqrt(0.7 + 0.45 * long);
      this.q.setFromUnitVectors(this.z, this.d.set(...d.v).normalize());
      this.air.setMatrixAt(
        i,
        this.m.compose(this.o.set(...d.p), this.q, this.s.set(d.r * thin, d.r * thin, d.r * long)),
      );
    });
    this.puddles.forEach((w, i) => {
      const a = w.age,
        big =
          a < SPREAD
            ? 1 + 1.5 * Math.sin(((a / SPREAD) * Math.PI) / 2)
            : a < SETTLE
              ? 2.5 - (0.75 * (a - SPREAD)) / (SETTLE - SPREAD)
              : 1.75,
        dry = a < STAY ? 1 : 1 - ((a - STAY) / (GONE - STAY)) ** 1.6,
        tall =
          (a < SPREAD ? 0.5 : a < SETTLE ? 0.5 + (0.5 * (a - SPREAD)) / (SETTLE - SPREAD) : 1) *
          Math.sqrt(Math.max(0, dry)),
        k = w.r * big * (0.25 + 0.75 * dry);
      this.q.setFromAxisAngle(this.z, w.turn);
      this.floor.setMatrixAt(
        i,
        this.m.compose(this.o.set(...w.p), this.q, this.s.set(k * w.wide, k, w.r * 0.95 * tall)),
      );
    });
    this.air.count = this.drops.length;
    this.floor.count = this.puddles.length;
    this.air.instanceMatrix.needsUpdate = this.floor.instanceMatrix.needsUpdate = true;
  }
  /** Draws one speck of each while loading, so the first splash does not stutter. */
  warm(): void {
    this.drops = [{ p: [0, 0, 0.1], v: [0, 0, 0.01], r: 0.002, small: true }];
    this.puddles = [{ p: [0, 0, 0.1], r: 0.002, age: 0.1, turn: 0, wide: 1 }];
    this.write();
  }
  clear(): void {
    this.drops = [];
    this.puddles = [];
    this.air.count = this.floor.count = 0;
  }
}

/** Round in front, drawn out to a point behind; it flies along +z. */
function tear(): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i <= 22; i++) {
    const u = i / 22;
    pts.push(
      u < 0.5
        ? new THREE.Vector2(Math.max(0.001, (u / 0.5) ** 1.25 * (1 - 0.06 * Math.sin(u * 6.28))), -2.3 * (1 - u / 0.5))
        : new THREE.Vector2(Math.max(0.001, Math.cos((u - 0.5) * Math.PI)), Math.sin((u - 0.5) * Math.PI)),
    );
  }
  const g = new THREE.LatheGeometry(pts, 18);
  g.rotateX(Math.PI / 2);
  g.computeVertexNormals();
  return g;
}
/** A low bead with a slightly uneven edge. */
function bead(): THREE.BufferGeometry {
  const A = 30,
    R = 7,
    pos: number[] = [],
    idx: number[] = [];
  for (let j = 0; j <= R; j++)
    for (let i = 0; i < A; i++) {
      const t = j / R,
        a = (i / A) * Math.PI * 2,
        edge = 1 + 0.08 * Math.sin(2 * a + 0.5) + 0.07 * Math.sin(3 * a + 1.9) + 0.03 * Math.sin(5 * a);
      pos.push(Math.cos(a) * t * edge, Math.sin(a) * t * edge, 0.62 * Math.sqrt(1 - t * t));
    }
  for (let j = 0; j < R; j++)
    for (let i = 0; i < A; i++) {
      const a = j * A + i,
        b = j * A + ((i + 1) % A),
        c = a + A,
        d = b + A;
      idx.push(a, c, b, b, c, d);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
/** Clear blue water as seen from above: a darker edge, light gathered on the side away from the sun, and one hard glint toward it. */
function waterMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `varying vec3 vN; varying vec3 vE;
      void main() { mat4 m = modelMatrix * instanceMatrix; vec4 w = m * vec4(position, 1.0); vN = normalize(transpose(inverse(mat3(m))) * normal); vE = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */ `varying vec3 vN; varying vec3 vE; const vec3 sun = vec3(${SUN.map((v) => v.toFixed(4)).join(',')});
      void main() {
        vec3 n = normalize(vN); float face = max(dot(n, vE), 0.0), edge = 1.0 - face, far = dot(n.xy, -normalize(sun.xy));
        vec3 c = mix(vec3(0.012, 0.23, 0.72), vec3(0.03, 0.40, 0.92), smoothstep(-0.7, 0.4, far)); c = mix(c, vec3(0.32, 0.80, 1.0), smoothstep(0.12, 0.85, far) * (1.0 - smoothstep(0.80, 1.0, edge)));
        c = mix(c, vec3(0.004, 0.12, 0.46), smoothstep(0.62, 1.0, edge) * 0.8);
        float glint = smoothstep(0.955, 0.985, dot(n, normalize(sun + vE)));
        gl_FragColor = vec4(mix(c, vec3(1.0), glint), mix(mix(0.72, 0.94, smoothstep(0.25, 0.9, edge)), 1.0, glint));
        #include <colorspace_fragment>
      }`,
  });
}
