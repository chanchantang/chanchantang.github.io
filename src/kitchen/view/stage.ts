import * as THREE from 'three';
import { halvesOf, strayGlsl, type Crack, type Half, type Wear } from '../board';
import { BOARD, CAMERA_Z, COUNTER_Z, FRAME, type LayoutId } from '../config';
import type { Thump } from '../thump/heat';

const RIPPLES = 3,
  WORN = 4;
/** Things that stand in the light: hidden from the pass that measures soft contact shadows. */
export const SCENERY = 1;

/**
 * Counter and board. Two pictures of the same kitchen, one sunlit and one shaded; the live shadow chooses between them,
 * so food shadows merge with the window's own shadows instead of darkening them twice.
 */
export class Stage {
  readonly group = new THREE.Group();
  readonly marks: Marks;
  private uniforms;
  private material: THREE.ShaderMaterial;
  private contact: Contact;
  private board: THREE.Mesh;
  private halves: { mesh: THREE.Mesh; half: Half }[] = [];
  /** seconds since the board broke */
  private since = 9;
  constructor(
    private renderer: THREE.WebGLRenderer,
    readonly layout: LayoutId,
    sun: THREE.Texture,
    shade: THREE.Texture,
  ) {
    const [bw, bh] = BOARD[layout],
      [pw, ph] = FRAME[layout].plate;
    this.marks = new Marks(renderer, bw, bh);
    this.contact = new Contact(renderer, layout);
    this.uniforms = THREE.UniformsUtils.merge([
      THREE.UniformsLib.lights,
      {
        uSun: { value: null },
        uShade: { value: null },
        uMarks: { value: null },
        uContact: { value: null },
        uPlate: { value: new THREE.Vector2(pw, ph) },
        uBoard: { value: new THREE.Vector2(bw, bh) },
        uArea: { value: new THREE.Vector2(...this.contact.area) },
        uWear: { value: Array.from({ length: WORN }, () => new THREE.Vector4()) },
        uWearSeed: { value: new THREE.Vector4() },
        uCrack: { value: new THREE.Vector4() },
        uOpen: { value: new THREE.Vector2() },
        uRipple: { value: Array.from({ length: RIPPLES }, () => new THREE.Vector4(0, 0, -1, 0)) },
      },
    ]) as Record<string, THREE.IUniform>;
    this.uniforms.uSun!.value = sun;
    this.uniforms.uShade!.value = shade;
    this.uniforms.uMarks!.value = this.marks.texture;
    this.uniforms.uContact!.value = this.contact.texture;
    this.material = new THREE.ShaderMaterial({
      lights: true,
      uniforms: this.uniforms,
      vertexShader: /* glsl */ `
        #include <common>
        #include <shadowmap_pars_vertex>
        attribute vec3 rest; varying vec3 vP, vRest;
        void main() {
          #include <beginnormal_vertex>
          #include <defaultnormal_vertex>
          #include <begin_vertex>
          #include <project_vertex>
          #include <worldpos_vertex>
          #include <shadowmap_vertex>
          vP = (modelMatrix * vec4(transformed, 1.0)).xyz; vRest = rest;
        }`,
      fragmentShader: /* glsl */ `
        #include <common>
        #include <bsdfs>
        #include <lights_pars_begin>
        #include <shadowmap_pars_fragment>
        #include <shadowmask_pars_fragment>
        varying vec3 vP, vRest;
        uniform vec4 uWear[${WORN}], uWearSeed, uCrack; uniform vec2 uOpen;
        ${strayGlsl}
        float grit(vec2 p){ return fract(sin(dot(floor(p), vec2(12.9898, 78.233))) * 43758.5453); }
        uniform sampler2D uSun, uShade, uMarks, uContact;
        uniform vec2 uPlate, uBoard, uArea;
        uniform vec4 uRipple[${RIPPLES}];
        void main() {
          vec2 push = vec2(0.0); float glint = 0.0;
          for (int i = 0; i < ${RIPPLES}; i++) {
            vec4 r = uRipple[i]; if (r.z < 0.0) continue;
            vec2 d = vP.xy - r.xy; float l = length(d), w = (l - r.z * 21.0) / 0.42, k = exp(-w * w) * r.w * exp(-r.z * 5.5);
            push += d / max(l, 0.001) * k * w; glint += k * -w;
          }
          // a half that has moved keeps its own piece of the picture; between the halves the counter shows, borrowed from beside the board
          vec3 at = vRest; vec2 cn = vec2(cos(uCrack.z), sin(uCrack.z)); bool top = at.z > -0.02, gap = uOpen.x > 0.0 && at.z < -0.6 && all(lessThan(abs(at.xy), uBoard * 0.5 + 0.02));
          if (gap) at.x = uBoard.x * 0.5 + 1.9 + clamp(dot(vP.xy - uCrack.xy, cn), -1.0, 1.0);
          vec2 q = (at.xy - push * 0.085) * ${CAMERA_Z.toFixed(1)} / (${CAMERA_Z.toFixed(1)} - at.z), uv = q / uPlate + 0.5;
          float lit = getShadowMask();
          vec3 c = mix(texture2D(uShade, uv).rgb, texture2D(uSun, uv).rgb, lit);
          vec2 a = vP.xy / uArea + 0.5;
          float near = texture2D(uContact, vec2(1.0 - a.x, a.y)).r;
          c *= 1.0 - 0.62 * near;
          if (gap) c *= 0.34;
          if (top) {
            vec2 m = at.xy / uBoard + 0.5, e = vec2(0.012, 0.0) / uBoard;
            float g = texture2D(uMarks, m).r, rim = texture2D(uMarks, m + e).r - texture2D(uMarks, m - e).r;
            c = mix(c, c * vec3(0.30, 0.18, 0.10), g * 0.95); c *= 1.0 + 0.42 * clamp(rim, -1.0, 1.0) * (1.0 - g);
            for (int i = 0; i < ${WORN}; i++) {
              float l = uWear[i].w; if (l <= 0.0) continue; float a = uWear[i].z, sd = uWearSeed[i]; vec2 n = vec2(cos(a), sin(a)), d = at.xy - uWear[i].xy; float o = dot(d, n), t = -d.x * n.y + d.y * n.x;
              // the notch: wider and darker with every blow, torn at its edges, with the light catching the far wall
              float torn = 0.7 + 0.5 * grit(vec2(t * 26.0, sd)) + 0.25 * sin(t * 17.0 + sd), end = smoothstep(1.0 + 0.35 * l, 0.25, abs(t)), w = (0.012 + 0.105 * l * l + 0.03 * l) * end * torn, k = end > 0.0 ? 1.0 - smoothstep(w * 0.7, w + 0.012, abs(o)) : 0.0, wall = clamp(o / max(w, 0.001), -1.0, 1.0);
              vec3 deep = mix(vec3(0.42, 0.27, 0.13), vec3(0.045, 0.02, 0.008), smoothstep(0.1, 0.9, l) * (1.0 - 0.55 * abs(wall))) * (1.0 + 0.75 * smoothstep(0.1, 0.9, wall) * lit);
              float lip = (1.0 - smoothstep(w, w + 0.05 + 0.05 * l, abs(o))) * end * (1.0 - k) * smoothstep(0.1, 0.4, l); c = mix(c, vec3(0.86, 0.68, 0.42) * (0.55 + 0.5 * lit), lip * 0.55 * torn); c = mix(c, deep, k * smoothstep(0.02, 0.25, l));
              // then cracks run out from it, first short, in the end from edge to edge
              float go = smoothstep(0.36, 1.0, l), far = 0.9 + 13.0 * go * go, run = go > 0.0 ? smoothstep(far, far * 0.55, abs(t)) : 0.0, cw = (0.006 + 0.022 * go) * run, e = abs(o - stray(t, sd));
              c = mix(c, vec3(0.05, 0.022, 0.01), run * (1.0 - smoothstep(cw, cw + 0.010, e)) * 0.92); c *= 1.0 + 0.25 * run * go * (1.0 - smoothstep(0.0, 0.03, abs(o - stray(t, sd) - cw - 0.02)));
              for (int b = 0; b < 4; b++) { float s = b < 2 ? 1.0 : -1.0, t0 = s * (0.75 + 0.9 * float(b - (b / 2) * 2) + 0.3 * sin(sd + float(b))), u = (t - t0) * s, side = mod(float(b), 2.0) < 0.5 ? 1.0 : -1.0, len = 1.5 * smoothstep(0.5, 1.0, l), be = abs(o - stray(t0, sd) - side * (u * 0.62 + 0.05 * sin(u * 9.0 + sd))); if (u > 0.0 && u < len) c = mix(c, vec3(0.07, 0.03, 0.012), (1.0 - smoothstep(0.004, 0.018, be)) * (1.0 - u / len) * 0.8); }
            }
          }
          if (uOpen.x > 0.0 && at.z > -0.66) { // torn wood: pale and splintered along the break, and all the way down it
            vec2 d = at.xy - uCrack.xy; float t = -d.x * cn.y + d.y * cn.x, e = abs(dot(d, cn) - stray(t, uCrack.w)), rag = 0.035 + 0.12 * pow(grit(vec2(t * 21.0, 3.0)), 3.0) + 0.05 * grit(vec2(t * 60.0, 9.0));
            float raw = top ? 1.0 - smoothstep(rag * 0.7, rag, e) : 1.0; c = mix(c, vec3(0.93, 0.75, 0.48) * (0.45 + 0.6 * lit) * (0.8 + 0.3 * grit(vec2(t * 44.0, at.z * 12.0))), raw * 0.85);
          }
          c *= 1.0 + 0.16 * glint;
          gl_FragColor = vec4(c, 1.0);
          #include <colorspace_fragment>
        }`,
    });
    this.slab(new THREE.PlaneGeometry(40, 40));
    this.board = this.slab(roundedSlab(bw, bh, 0.42, -COUNTER_Z));
  }
  /** `around` is the point the shape is stored around, so that it can turn there. */
  private slab(g: THREE.BufferGeometry, around: [number, number] = [0, 0]): THREE.Mesh {
    const p = g.getAttribute('position'),
      rest = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      rest[i * 3] = p.getX(i);
      rest[i * 3 + 1] = p.getY(i);
      rest[i * 3 + 2] = p.getZ(i) + COUNTER_Z;
    }
    g.setAttribute('rest', new THREE.BufferAttribute(rest, 3));
    g.translate(-around[0], -around[1], 0);
    const m = new THREE.Mesh(g, this.material);
    m.position.set(around[0], around[1], COUNTER_Z);
    m.receiveShadow = true;
    m.layers.set(SCENERY);
    this.group.add(m);
    return m;
  }
  /** Shows how badly the most beaten spots are worn. */
  worn(spots: readonly Wear[]): void {
    const at = this.uniforms.uWear!.value as THREE.Vector4[],
      seed: [number, number, number, number] = [0, 0, 0, 0];
    const list = [...spots]
      .filter((s) => s.hits > 1)
      .sort((a, b) => b.level - a.level)
      .slice(0, WORN);
    at.forEach((v, i) => {
      const s = list[i];
      if (s) {
        v.set(s.x, s.y, (s.yaw * Math.PI) / 180, s.level);
        seed[i as 0 | 1 | 2 | 3] = s.seed;
      } else v.set(0, 0, 0, 0);
    });
    (this.uniforms.uWearSeed!.value as THREE.Vector4).set(...seed);
  }
  /** Puts two torn halves in place of the board. */
  split(c: Crack, at: 'now' | 'before'): Half[] {
    this.mend();
    (this.uniforms.uCrack!.value as THREE.Vector4).set(c.x, c.y, (c.yaw * Math.PI) / 180, c.seed);
    (this.uniforms.uOpen!.value as THREE.Vector2).x = 1;
    this.board.visible = false;
    this.since = at === 'now' ? 0 : 9;
    for (const half of halvesOf(this.layout, c))
      this.halves.push({
        half,
        mesh: this.slab(
          new THREE.ExtrudeGeometry(new THREE.Shape(half.outline.map(([x, y]) => new THREE.Vector2(x, y))), {
            depth: -COUNTER_Z,
            bevelEnabled: false,
          }),
          half.middle,
        ),
      });
    this.update(0);
    return this.halves.map((h) => h.half);
  }
  mend(): void {
    for (const { mesh } of this.halves.splice(0)) {
      this.group.remove(mesh);
      mesh.geometry.dispose();
    }
    this.board.visible = true;
    (this.uniforms.uOpen!.value as THREE.Vector2).x = 0;
  }
  /** The halves are thrown apart, hop and fall back. Returns how far along that is, 0 to 1. */
  update(dt: number): number {
    if (!this.halves.length) return 0;
    this.since += dt;
    const t = Math.min(1, this.since / 0.34),
      k = 1 - (1 - t) ** 3,
      hop = Math.sin(Math.PI * Math.min(1, t * 1.25)) * (t < 0.8 ? 1 : 0);
    for (const { mesh, half } of this.halves) {
      mesh.position.set(half.middle[0] + half.by[0] * k, half.middle[1] + half.by[1] * k, COUNTER_Z + 0.3 * hop);
      mesh.rotation.z = half.turn * k;
    }
    return k;
  }
  /** Ring spreading from recent hits. Barely there for a calm cut. */
  ripple(waves: readonly Thump[], time: number, on: boolean): void {
    const u = this.uniforms.uRipple!.value as THREE.Vector4[],
      live = on ? waves.filter((w) => time - w.t < 0.6 && w.power > 0.2).slice(-RIPPLES) : [];
    u.forEach((v, i) => {
      const w = live[i];
      if (w) v.set(w.x, w.y, time - w.t, 0.1 + 0.9 * w.heat);
      else v.z = -1;
    });
  }
  /** Darkens the board softly where things touch it. */
  updateContact(scene: THREE.Scene): void {
    this.contact.render(this.renderer, scene);
  }
  dispose(): void {
    this.material.dispose();
    this.marks.dispose();
    this.contact.dispose();
    for (const m of this.group.children) (m as THREE.Mesh).geometry.dispose();
    for (const k of ['uSun', 'uShade']) (this.uniforms[k]!.value as THREE.Texture).dispose();
  }
}

function roundedSlab(w: number, h: number, r: number, depth: number): THREE.BufferGeometry {
  const s = new THREE.Shape(),
    x = w / 2,
    y = h / 2;
  s.moveTo(-x + r, -y);
  s.lineTo(x - r, -y);
  s.absarc(x - r, -y + r, r, -Math.PI / 2, 0, false);
  s.lineTo(x, y - r);
  s.absarc(x - r, y - r, r, 0, Math.PI / 2, false);
  s.lineTo(-x + r, y);
  s.absarc(-x + r, y - r, r, Math.PI / 2, Math.PI, false);
  s.lineTo(-x, -y + r);
  s.absarc(-x + r, -y + r, r, Math.PI, Math.PI * 1.5, false);
  return new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments: 10 });
}

export interface Mark {
  x: number;
  y: number;
  yaw: number;
  length: number;
  deep: number;
}
/** Every cut stamps a groove into one picture, so a thousand marks cost the same as one. */
export class Marks {
  private target: THREE.WebGLRenderTarget;
  private scene = new THREE.Scene();
  private camera: THREE.OrthographicCamera;
  private quad: THREE.Mesh;
  private seed = 0;
  /** every groove, so they can be drawn again after a rotation or lost graphics */
  readonly list: Mark[] = [];
  constructor(
    private renderer: THREE.WebGLRenderer,
    w: number,
    h: number,
  ) {
    const px = 170;
    this.target = new THREE.WebGLRenderTarget(Math.round(w * px), Math.round(h * px), {
      format: THREE.RedFormat,
      type: THREE.UnsignedByteType,
      depthBuffer: false,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
    });
    this.camera = new THREE.OrthographicCamera(-w / 2, w / 2, h / 2, -h / 2, -1, 1);
    this.quad = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.ShaderMaterial({
        transparent: true,
        depthTest: false,
        blending: THREE.CustomBlending,
        blendEquation: THREE.MaxEquation,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneFactor,
        uniforms: { uSeed: { value: 0 }, uDeep: { value: 1 } },
        vertexShader:
          'varying vec2 v; void main(){ v = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader:
          'varying vec2 v; uniform float uSeed, uDeep; void main(){ float along = 1.0 - abs(v.y), w = (0.30 + 0.05 * sin(v.y * 9.0 + uSeed)) * smoothstep(0.0, 0.55, along); float c = v.x + 0.10 * sin(v.y * 3.0 + uSeed * 2.0); float g = (1.0 - smoothstep(w * 0.35, w + 0.02, abs(c))) * smoothstep(0.0, 0.10, along); gl_FragColor = vec4(g * uDeep, 0.0, 0.0, 1.0); }',
      }),
    );
    this.scene.add(this.quad);
    this.clear();
  }
  get texture(): THREE.Texture {
    return this.target.texture;
  }
  stamp(k: Mark): void {
    const { x, y, yaw, length, deep } = k;
    const m = this.quad.material as THREE.ShaderMaterial;
    m.uniforms.uSeed!.value = this.seed += 1.7;
    m.uniforms.uDeep!.value = deep;
    this.quad.position.set(x, y, 0);
    this.quad.rotation.z = (yaw * Math.PI) / 180;
    this.quad.scale.set(0.13, length, 1);
    this.draw(() => this.renderer.render(this.scene, this.camera));
    this.list.push(k);
  }
  clear(): void {
    this.draw(() => {
      const c = this.renderer.getClearColor(new THREE.Color()),
        a = this.renderer.getClearAlpha();
      this.renderer.setClearColor(0, 1);
      this.renderer.clear();
      this.renderer.setClearColor(c, a);
      this.quad.visible = false;
      this.renderer.render(this.scene, this.camera);
      this.quad.visible = true;
    });
    /* drawing nothing refreshes the smaller copies used from a distance, which clearing alone leaves as they were */ this.list.length = 0;
  }
  private draw(run: () => void): void {
    const r = this.renderer,
      t = r.getRenderTarget(),
      auto = r.autoClear,
      sh = r.shadowMap.autoUpdate;
    r.shadowMap.autoUpdate = false;
    r.autoClear = false;
    r.setRenderTarget(this.target);
    run();
    r.setRenderTarget(t);
    r.autoClear = auto;
    r.shadowMap.autoUpdate = sh;
  }
  dispose(): void {
    this.target.dispose();
    this.quad.geometry.dispose();
    (this.quad.material as THREE.Material).dispose();
  }
}

/** Looks up at the food from below and blurs what it sees: the soft dark line where something rests on wood. */
class Contact {
  readonly area: [number, number];
  private a: THREE.WebGLRenderTarget;
  private b: THREE.WebGLRenderTarget;
  private camera: THREE.OrthographicCamera;
  private depth: THREE.ShaderMaterial;
  private blur: THREE.ShaderMaterial;
  private screen = new THREE.Scene();
  private flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private quad: THREE.Mesh;
  constructor(_: THREE.WebGLRenderer, layout: LayoutId) {
    const [w, h] = (this.area = layout === 'desktop' ? [18, 11] : [10, 19]),
      px = 26,
      o = { depthBuffer: true, generateMipmaps: false };
    this.a = new THREE.WebGLRenderTarget(w * px, h * px, o);
    this.b = new THREE.WebGLRenderTarget(w * px, h * px, { ...o, depthBuffer: false });
    this.camera = new THREE.OrthographicCamera(-w / 2, w / 2, h / 2, -h / 2, 0, 1.6);
    this.camera.position.set(0, 0, COUNTER_Z - 0.02);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(0, 0, 5);
    const [bw, bh] = BOARD[layout];
    // the board's size is not written into the program, so that both layouts can share it
    this.depth = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: { half_: { value: new THREE.Vector2(bw / 2, bh / 2) } },
      vertexShader:
        'varying vec3 p; void main(){ vec4 q = vec4(position, 1.0);\n#ifdef USE_INSTANCING\n q = instanceMatrix * q;\n#endif\n q = modelMatrix * q; p = q.xyz; gl_Position = projectionMatrix * viewMatrix * q; }',
      fragmentShader: `varying vec3 p; uniform vec2 half_; void main(){ float on = step(abs(p.x), half_.x) * step(abs(p.y), half_.y); float h = max(0.0, p.z - mix(${COUNTER_Z}, 0.0, on)); gl_FragColor = vec4(vec3(exp(-h * 3.4)), 1.0); }`,
    });
    this.blur = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: { t: { value: null }, s: { value: new THREE.Vector2() } },
      vertexShader: 'varying vec2 v; void main(){ v = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader:
        'varying vec2 v; uniform sampler2D t; uniform vec2 s; void main(){ float a = 0.0, w = 0.0; for (int i = -7; i <= 7; i++) { float k = exp(-float(i * i) / 20.0); a += texture2D(t, v + s * float(i)).r * k; w += k; } gl_FragColor = vec4(vec3(a / w), 1.0); }',
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.blur);
    this.screen.add(this.quad);
  }
  get texture(): THREE.Texture {
    return this.a.texture;
  }
  render(r: THREE.WebGLRenderer, scene: THREE.Scene): void {
    const t = r.getRenderTarget(),
      sh = r.shadowMap.autoUpdate,
      clear = r.getClearColor(new THREE.Color()),
      ca = r.getClearAlpha(),
      over = scene.overrideMaterial,
      env = scene.background;
    r.shadowMap.autoUpdate = false;
    scene.overrideMaterial = this.depth;
    scene.background = null;
    r.setClearColor(0, 1);
    r.setRenderTarget(this.a);
    r.clear();
    r.render(scene, this.camera);
    scene.overrideMaterial = over;
    scene.background = env;
    const u = this.blur.uniforms,
      [w, h] = [this.a.width, this.a.height];
    u.t!.value = this.a.texture;
    (u.s!.value as THREE.Vector2).set(1 / w, 0);
    r.setRenderTarget(this.b);
    r.render(this.screen, this.flat);
    u.t!.value = this.b.texture;
    (u.s!.value as THREE.Vector2).set(0, 1 / h);
    r.setRenderTarget(this.a);
    r.render(this.screen, this.flat);
    r.setRenderTarget(t);
    r.shadowMap.autoUpdate = sh;
    r.setClearColor(clear, ca);
  }
  dispose(): void {
    this.a.dispose();
    this.b.dispose();
    this.depth.dispose();
    this.blur.dispose();
    this.quad.geometry.dispose();
  }
}
