import * as THREE from 'three';
import { STATIONS, type Girth } from '../cut/face';
import type { Piece } from '../cut/pieces';

const ROWS = 256,
  WIDE = STATIONS + 1;
const data = new Float32Array(WIDE * ROWS * 4),
  rows = new Map<Girth, number>();
/** One line for every food part: its middle and half-size along the core, and its length in the last place. */
export const girths = { value: new THREE.DataTexture(data, WIDE, ROWS, THREE.RGBAFormat, THREE.FloatType) };
function rowOf(g: Girth): number {
  let r = rows.get(g);
  if (r !== undefined) return r;
  r = rows.size % ROWS;
  rows.set(g, r);
  g.rows.forEach((v, i) => {
    data.set(v, (r! * WIDE + i) * 4);
  });
  data[(r * WIDE + STATIONS) * 4] = g.long;
  girths.value.needsUpdate = true;
  return r;
}
/** Tells every corner of a cut piece where it was in the whole food: along the core, and across it both ways. */
export function addGrain(geo: THREE.BufferGeometry, order: [number, number][], p: Piece): void {
  const pos = geo.getAttribute('position').array,
    out = new Float32Array(order.length * 12),
    k = 1 / p.scale;
  order.forEach(([solid], t) => {
    const g = p.girths[p.part[solid]!]!,
      row = rowOf(g),
      [a, b, c] = g.axis;
    for (let i = t * 9, o = t * 12; i < t * 9 + 9; i += 3, o += 4) {
      const x = (pos[i]! + p.origin[0]) * k,
        y = (pos[i + 1]! + p.origin[1]) * k,
        z = (pos[i + 2]! + p.origin[2]) * k;
      out[o] = x * a[0] + y * a[1] + z * a[2] - g.x0;
      out[o + 1] = x * b[0] + y * b[1] + z * b[2];
      out[o + 2] = x * c[0] + y * c[1] + z * c[2];
      out[o + 3] = row;
    }
  });
  geo.setAttribute('grain', new THREE.BufferAttribute(out, 4));
}

/**
 * `deep` is the depth of the lowest point, `cell` how long a seed or streak is along the core, `spin` how far the picture may turn from slice to slice (in turns), `base` how it is turned to begin with,
 * `close` the share of the length at each end that is plain flesh, and `seeds` the size of loose seeds lying in the pits.
 */
export interface Grain {
  deep: number;
  cell?: number;
  spin?: number;
  base?: number;
  close: number;
  seeds?: number;
}

/**
 * Colours a cut face by where it lies in the food. The picture of a round slice is carried along the core: cut straight across it shows as it is,
 * at a slant it stretches into the right oval, and lengthwise the core and pockets become stripes with seeds in rows.
 * Its heights are followed the same way, so pits sink on every face. Seeds in the pits are true little solids at fixed places in the food.
 */
export function withGrain({ deep, cell = 0, spin = 0, base = 0, close, seeds = 0 }: Grain) {
  const f = (v: number): string => v.toFixed(4);
  const findSeeds = /* glsl */ `
          if (was > 0.25 && r < 0.86) {
            vec3 nf = normalize(cross(e1, e2)), dir = fx * dot(slide, a) + fy * dot(slide, b) - nf * ${f(deep)} * length(e1), end = vGrain + dir * was, near = floor(end / ${f(seeds * 4)} - 0.5); float best = was; vec3 fN = vec3(0.0);
            for (int i = 0; i < 8; i++) {
              vec3 id = near + vec3(mod(float(i), 2.0), mod(floor(float(i) / 2.0), 2.0), floor(float(i) / 4.0)), rnd = fract(sin(vec3(dot(id, vec3(127.1, 311.7, 74.7)), dot(id, vec3(269.5, 183.3, 246.1)), dot(id, vec3(113.5, 271.9, 124.6)))) * 43758.5453);
              vec3 c = (id + 0.5 + (rnd - 0.5) * 0.66) * ${f(seeds * 4)}, ax = normalize(vec3(rnd.x - 0.5, c.yz - g.xy) + 1e-4); float size = ${f(seeds)} * (0.85 + 0.3 * rnd.z);
              if (textureLod(normalMap, 0.5 + gTurn * ((c.yz - g.xy) / g.zw / 2.03), 3.0).b > 0.42) continue; // only seeds that lie in the gel
              vec3 o = vGrain - c, q = o - ax * dot(o, ax) * 0.42, w = dir - ax * dot(dir, ax) * 0.42, e = end - c; e -= ax * dot(e, ax) * 0.42; gHalo = max(gHalo, 1.0 - smoothstep(size * 0.9, size * 1.75, length(e)));
              float A = dot(w, w), B = dot(q, w), D = B * B - A * (dot(q, q) - size * size); if (D < 0.0) continue; D = sqrt(D); float t = max(0.0, (-B - D) / A); if ((-B + D) / A < 0.0 || t >= best) continue;
              best = t; vec3 m = q + w * t; gSeed = 1.0; gSeedLit = length(m) / size; fN = t > 0.0 ? normalize(m - ax * dot(m, ax) * 0.42) : nf;
            }
            if (gSeed > 0.5) { gSeedN = normalize(gT1 * dot(fN, normalize(e1)) + gT2 * dot(fN, normalize(e2)) + gN * dot(fN, nf)); was = best; }
          }`;
  return (s: THREE.WebGLProgramParametersWithUniforms): void => {
    s.uniforms.uGirth = girths;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 grain; varying vec3 vGrain; varying float vRow;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGrain = grain.xyz; vRow = grain.w;');
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
      uniform highp sampler2D uGirth; varying vec3 vGrain; varying float vRow; float gKeep = 1.0; vec2 gX, gY;`,
      )
      .replace(
        '#include <map_fragment>',
        /* glsl */ `
      #define PIT(uv) (1.0 - mix(0.84, textureGrad(normalMap, uv, gX, gY).b, gKeep))
      vec3 gT1 = vec3(1.0, 0.0, 0.0), gT2 = vec3(0.0, 1.0, 0.0), gN = normalize(vNormal), gSeedN = gN; vec2 gE1 = vec2(0.0), gE2 = vec2(0.0), gUv, gFlesh; mat2 gTurn; float gSharp = 1.0, gOpen = 1.0, gSeed = 0.0, gSeedLit = 0.0, gHalo = 0.0;
      #ifdef DOUBLE_SIDED
        gN *= gl_FrontFacing ? 1.0 : -1.0;
      #endif
      {
        vec3 q0 = dFdx(-vViewPosition), q1 = dFdy(-vViewPosition), fx = dFdx(vGrain), fy = dFdy(vGrain);
        float row = (floor(vRow + 0.5) + 0.5) / ${f(ROWS)}, len = texture2D(uGirth, vec2(${f((STATIONS + 0.5) / WIDE)}, row)).r, along = clamp(vGrain.x / len, 0.0, 1.0);
        float at = along * ${f(STATIONS - 1)}, i0 = min(floor(at), ${f(STATIONS - 2)}); vec4 g = mix(texture2D(uGirth, vec2((i0 + 0.5) / ${f(WIDE)}, row)), texture2D(uGirth, vec2((i0 + 1.5) / ${f(WIDE)}, row)), at - i0); g.zw = max(g.zw, vec2(0.004));
        vec2 d = (vGrain.yz - g.xy) / g.zw; float r = max(length(d), 1e-4), which = vMapUv.x; gOpen = smoothstep(${f(close * 0.35)}, ${f(close)}, min(along, 1.0 - along));
        ${cell ? /* glsl */ `if (vMapUv.y > 0.5) { float layer = vGrain.x / ${f(cell)} + 0.9 * sin(d.x * 6.0 + 1.0) + 0.9 * sin(d.y * 7.0 + 2.0); which = fract(sin(floor(layer) * 12.9898) * 43758.5453); gSharp = max(1.0 - smoothstep(0.26, 0.48, abs(fract(layer) - 0.5)), smoothstep(0.8, 0.9, r)); }` : ''}
        gKeep = gSharp * gOpen; float turn = 6.28318 * (${f(base)} + ${f(spin)} * (which - 0.5)), c = cos(turn), n = sin(turn); gTurn = mat2(c, n, -n, c);
        vec2 toUv = 1.0 / (2.03 * g.zw); gX = fx.yz * toUv; gY = fy.yz * toUv; gUv = 0.5 + gTurn * (d / 2.03); gFlesh = 0.5 + gTurn * (d / 2.03 * max(r, 0.87) / r);
        // in-plane directions of the face, and what a step along each means inside the food
        vec3 a = cross(q1, gN), b = cross(gN, q0); float det = dot(q0, a);
        if (abs(det) > 1e-12) {
          a /= det; b /= det; gT1 = normalize(q0); gT2 = cross(gN, gT1); vec3 e1 = fx * dot(gT1, a) + fy * dot(gT1, b), e2 = fx * dot(gT2, a) + fy * dot(gT2, b); gE1 = e1.yz / max(length(e1), 1e-6); gE2 = e2.yz / max(length(e2), 1e-6);
          vec3 eye = normalize(vViewPosition), slide = -(eye - gN * dot(eye, gN)) / max(dot(eye, gN), 0.3) * ${f(deep)}; vec2 step_ = gTurn * ((fx.yz * dot(slide, a) + fy.yz * dot(slide, b)) * toUv);
          float was = 0.0, last = 0.0;
          for (int i = 0; i <= 12; i++) { float t = float(i) / 12.0, now = PIT(gUv + step_ * t) - t; if (now <= 0.0) { was = max(0.0, (float(i) - 1.0 + last / max(1e-4, last - now)) / 12.0); break; } last = now; was = t; }
          ${seeds ? findSeeds : ''}
          gUv += step_ * was;
          #if NUM_DIR_LIGHTS > 0
            vec3 sun = directionalLights[0].direction; float high = dot(sun, gN);
            if (high > 0.02) { vec3 lean = (sun - gN * high) / max(high, 0.25) * ${f(deep)}; vec2 toSun = gTurn * ((fx.yz * dot(lean, a) + fy.yz * dot(lean, b)) * toUv); float in_ = 0.0; for (int i = 1; i <= 7; i++) { float t = float(i) / 7.0 * was; in_ = max(in_, (was - t) - PIT(gUv + toSun * t)); } reliefSun = 1.0 - 0.8 * smoothstep(0.02, 0.22, in_); }
          #endif
        }
      }
      vec4 gLow = textureGrad(normalMap, gUv, gX, gY), sampledDiffuseColor = textureGrad(map, gUv, gX, gY); ${cell ? 'sampledDiffuseColor = mix(textureGrad(map, gUv, gX * 24.0 + vec2(0.03, 0.0), gY * 24.0 + vec2(0.0, 0.03)), sampledDiffuseColor, gSharp);' : ''}
      sampledDiffuseColor = mix(textureGrad(map, gFlesh, gX, gY), sampledDiffuseColor, gOpen); sampledDiffuseColor.rgb *= mix(0.62, 1.0, smoothstep(0.0, 0.75, mix(0.84, gLow.b, gKeep)));
      ${seeds ? 'sampledDiffuseColor.rgb = mix(sampledDiffuseColor.rgb, vec3(0.80, 0.21, 0.03), gHalo * 0.55); sampledDiffuseColor.rgb = mix(sampledDiffuseColor.rgb, mix(vec3(0.98, 0.80, 0.42), vec3(0.80, 0.50, 0.17), gSeedLit * gSeedLit), gSeed);' : ''} diffuseColor *= sampledDiffuseColor;`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        /* glsl */ `
      { vec2 m = gLow.xy * 2.0 - 1.0; vec2 rise = -(m / sqrt(max(0.05, 1.0 - dot(m, m)))) * normalScale * gKeep * gTurn; normal = normalize(gN - gT1 * dot(rise, gE1) - gT2 * dot(rise, gE2)); if (gSeed > 0.5) normal = gSeedN; }`,
      );
  };
}
