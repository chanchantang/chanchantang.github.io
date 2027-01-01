import * as THREE from 'three';
import { unpack } from '../unpack';
import { SUN } from '../config';

/** Values every material shares, so one update reaches the whole picture. */
export const shared = {
  uLook: { value: null as THREE.Data3DTexture | null },
  uWindow: { value: null as THREE.Texture | null },
};
const SUN_GLSL = `vec3(${SUN.map((v) => v.toFixed(6)).join(',')})`;

/** Colours in the mockups went through Blender's film treatment. This table reproduces it for anything drawn live. */
export async function loadLook(url: string): Promise<THREE.Data3DTexture> {
  const raw = new Uint8Array(await unpack(url)),
    n = 33,
    rgba = new Uint8Array(n ** 3 * 4);
  for (let i = 0; i < n ** 3; i++) {
    rgba[i * 4] = raw[i * 3]!;
    rgba[i * 4 + 1] = raw[i * 3 + 1]!;
    rgba[i * 4 + 2] = raw[i * 3 + 2]!;
    rgba[i * 4 + 3] = 255;
  }
  const t = new THREE.Data3DTexture(rgba, n, n, n);
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
}
export const LOOK_GLSL = /* glsl */ `
precision highp sampler3D;
uniform sampler3D uLook;
vec3 kitchenLook(vec3 c) {
  vec3 t = clamp((log2(max(c, vec3(0.00098))) + 10.0) / 16.5, 0.0, 1.0);
  vec3 s = texture(uLook, t * (32.0 / 33.0) + 0.5 / 33.0).rgb;
  return mix(pow((s + 0.055) / 1.055, vec3(2.4)), s / 12.92, vec3(lessThanEqual(s, vec3(0.04045))));
}`;
const WINDOW_GLSL = /* glsl */ `
uniform sampler2D uWindow;
varying vec3 vKitchen;
float windowLight(vec3 p) { vec3 s = ${SUN_GLSL}; vec2 q = p.xy - s.xy * (p.z / s.z); return texture2D(uWindow, q / vec2(26.0, 22.0) + 0.5).r; }`;

/** Gives a standard material the kitchen's window shadows and colour treatment. */
export function inKitchen<T extends THREE.Material>(
  m: T,
  extra?: (s: THREE.WebGLProgramParametersWithUniforms) => void,
): T {
  m.onBeforeCompile = (s) => {
    s.uniforms.uLook = shared.uLook;
    s.uniforms.uWindow = shared.uWindow;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vKitchen;').replace(
      '#include <project_vertex>',
      `#include <project_vertex>
      { vec4 kp = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        kp = instanceMatrix * kp;
      #endif
      vKitchen = (modelMatrix * kp).xyz; }`,
    );
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\n${LOOK_GLSL}\n${WINDOW_GLSL}\nfloat reliefSun = 1.0;`)
      .replace(
        '#include <lights_fragment_begin>',
        THREE.ShaderChunk.lights_fragment_begin.replace(
          'getDirectionalLightInfo( directionalLight, directLight );',
          'getDirectionalLightInfo( directionalLight, directLight );\n directLight.color *= windowLight(vKitchen) * reliefSun;',
        ),
      )
      .replace('#include <tonemapping_fragment>', 'gl_FragColor.rgb = kitchenLook(gl_FragColor.rgb);');
    extra?.(s);
  };
  m.customProgramCacheKey = () => `kitchen${extra?.toString() ?? ''}`;
  return m;
}

/**
 * Real depth for a flat face: the eye's ray is followed down into a height picture, so pits sink, seeds stand up and both shift as the slice turns.
 * The same picture casts small shadows from the sun. `deep` is the depth of the lowest point in board units.
 */
export function withRelief(deep: number) {
  return (s: THREE.WebGLProgramParametersWithUniforms): void => {
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <map_fragment>',
        /* glsl */ `
      vec2 kUv = vMapUv, kX = dFdx(vMapUv), kY = dFdy(vMapUv);
      {
        vec3 kN = normalize(vNormal), q0 = dFdx(-vViewPosition), q1 = dFdy(-vViewPosition), a = cross(q1, kN), b = cross(kN, q0); float det = dot(q0, a);
        #ifdef DOUBLE_SIDED
          kN *= gl_FrontFacing ? 1.0 : -1.0;
        #endif
        if (abs(det) > 1e-12) {
          vec3 gu = (a * kX.x + b * kY.x) / det, gv = (a * kX.y + b * kY.y) / det, eye = normalize(vViewPosition);
          float up = max(dot(eye, kN), 0.3); vec2 slope = -vec2(dot(eye, gu), dot(eye, gv)) / up * ${deep.toFixed(4)};
          float was = 0.0, now = 0.0, last = 0.0;
          for (int i = 0; i <= 12; i++) { float t = float(i) / 12.0, d = 1.0 - textureGrad(normalMap, vMapUv + slope * t, kX, kY).b; now = d - t; if (now <= 0.0) { float f = last / max(1e-4, last - now); was = max(0.0, (float(i) - 1.0 + f) / 12.0); break; } last = now; was = t; }
          kUv = vMapUv + slope * was;
          #if NUM_DIR_LIGHTS > 0
            vec3 sun = directionalLights[0].direction; float high = dot(sun, kN);
            if (high > 0.02) { vec2 toSun = vec2(dot(sun, gu), dot(sun, gv)) / max(high, 0.25) * ${deep.toFixed(4)}; float in_ = 0.0; for (int i = 1; i <= 7; i++) { float t = float(i) / 7.0 * was; in_ = max(in_, (was - t) - (1.0 - textureGrad(normalMap, kUv + toSun * t, kX, kY).b)); } reliefSun = 1.0 - 0.8 * smoothstep(0.02, 0.22, in_); }
          #endif
        }
      }
      vec4 sampledDiffuseColor = textureGrad(map, kUv, kX, kY); sampledDiffuseColor.rgb *= mix(0.62, 1.0, smoothstep(0.0, 0.75, textureGrad(normalMap, kUv, kX, kY).b)); diffuseColor *= sampledDiffuseColor;`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        /* glsl */ `
      { vec3 mapN = textureGrad(normalMap, kUv, kX, kY).xyz * 2.0 - 1.0; mapN.z = sqrt(max(0.05, 1.0 - dot(mapN.xy, mapN.xy))); mapN.xy *= normalScale; normal = normalize(tbn * mapN); }`,
      );
  };
}
/** Slope pictures keep height in blue, so depth of the slope is worked out from the other two. */
export function withSlope(s: THREE.WebGLProgramParametersWithUniforms): void {
  s.fragmentShader = s.fragmentShader.replace(
    '#include <normal_fragment_maps>',
    /* glsl */ `
      { vec3 mapN = texture2D(normalMap, vNormalMapUv).xyz * 2.0 - 1.0; mapN.z = sqrt(max(0.05, 1.0 - dot(mapN.xy, mapN.xy))); mapN.xy *= normalScale; normal = normalize(tbn * mapN); }`,
  );
}

/** Late-morning sun with one shadow picture over the whole board. */
export function makeSun(size: number, w: number, h: number): THREE.DirectionalLight {
  const l = new THREE.DirectionalLight(new THREE.Color(1, 0.87, 0.68), 5.6),
    c = l.shadow.camera;
  l.position.set(SUN[0] * 24, SUN[1] * 24, SUN[2] * 24);
  l.castShadow = true;
  const r = Math.hypot(w, h) / 2;
  c.left = -r;
  c.right = r;
  c.top = r * 0.86;
  c.bottom = -r * 0.86;
  c.near = 8;
  c.far = 42;
  l.shadow.mapSize.set(size, size);
  l.shadow.bias = -0.0006;
  l.shadow.normalBias = 0.022;
  l.shadow.radius = 2.2;
  return l;
}

/** What the blade mirrors: a bright kitchen with hard edges between light and dark, so it flashes as it turns. */
export function makeShine(renderer: THREE.WebGLRenderer): THREE.Texture {
  const scene = new THREE.Scene();
  scene.add(
    new THREE.Mesh(
      new THREE.SphereGeometry(60, 48, 32),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        vertexShader:
          'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
        fragmentShader: /* glsl */ `varying vec3 d;
    float bar(float x, float a, float b, float s) { return smoothstep(a - s, a + s, x) * (1.0 - smoothstep(b - s, b + s, x)); }
    void main(){ vec3 n = normalize(d); float az = atan(n.y, n.x), h = n.z + 0.10 * sin(az * 3.0 + 0.6) + 0.05 * sin(az * 7.0);
      vec3 c = mix(vec3(.30,.19,.10), vec3(.07,.08,.10), smoothstep(-.75, -.30, h)); c = mix(c, vec3(.42,.50,.58), smoothstep(-.02, .40, h)); c = mix(c, vec3(.24,.30,.38), smoothstep(.50, .80, h)); float over = smoothstep(.55, .8, h), g = n.y * .8 - n.x * .6; c += over * (vec3(2.8,2.8,2.7) * bar(g, .06, .17, .02) + vec3(.9,1.0,1.1) * bar(g, -.30, -.12, .04));
      float panes = 1.0 - .8 * smoothstep(.90, .97, abs(sin(az * 4.0 + .4)));
      c += vec3(4.6,4.5,4.3) * bar(h, -.13, .03, .018) * panes; c += vec3(1.7,1.75,1.8) * bar(h, -.40, -.34, .015); c += vec3(3.0,2.9,2.7) * bar(h, .30, .42, .02) * panes; c = mix(c, vec3(.05,.06,.08), .85 * bar(h, .07, .20, .03)); c += vec3(1.6,1.6,1.6) * bar(h, .70, .76, .02);
      gl_FragColor = vec4(c, 1.0); }`,
      }),
    ),
  );
  const gen = new THREE.PMREMGenerator(renderer),
    t = gen.fromScene(scene, 0, 0.1, 100).texture;
  gen.dispose();
  return t;
}

/** Sky, four window panes, and warm light bouncing back off the board: what glossy skins and the blade reflect. */
export function makeSurroundings(renderer: THREE.WebGLRenderer): THREE.Texture {
  const scene = new THREE.Scene(),
    sky = new THREE.Mesh(
      new THREE.SphereGeometry(60, 32, 24),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        vertexShader:
          'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
        fragmentShader: `varying vec3 d; void main(){ float z = normalize(d).z; vec3 up = vec3(.70,.84,1.0)*.40, board = vec3(.80,.46,.20)*.30, tile = vec3(.16,.42,.40)*.5; vec3 low = mix(tile, board, smoothstep(.15,.75,-z)); gl_FragColor = vec4(mix(low, up, smoothstep(-.06,.10,z)),1.0); }`,
      }),
    );
  scene.add(sky);
  for (const [x, y] of [
    [-9.2, 8.4],
    [-7.0, 9.7],
    [-10.5, 6.2],
    [-8.3, 7.5],
  ] as const) {
    const p = new THREE.Mesh(
      new THREE.PlaneGeometry(1.7, 1.7),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(14.3, 13.9, 13.2),
        side: THREE.DoubleSide,
        toneMapped: false,
      }),
    );
    p.position.set(x, y, 10.5);
    p.lookAt(0, 0, 0);
    scene.add(p);
  }
  const gen = new THREE.PMREMGenerator(renderer),
    t = gen.fromScene(scene, 0, 0.1, 100).texture;
  gen.dispose();
  return t;
}
