import * as THREE from 'three';
import { withGrain, type Grain } from './grain';
import { inKitchen, withRelief, withSlope } from './light';

const FILES = {
  tomato: 'tomato-inside',
  eggplant: 'eggplant-inside',
  carrot: 'carrot-inside',
  fishIn: 'fish-inside',
  cheese: 'cheese',
  fishSkin: 'fish-skin',
  onion: 'onion-inside',
  blade: 'blade',
  carrotSkin: 'carrot-skin',
  tomatoSkin: 'tomato-skin',
  eggplantSkin: 'eggplant-skin',
  onionSkin: 'onion-skin',
} as const;
/** slopes, and heights in blue: see art/skins.py */
const RELIEFS = {
  dents: 'blade-dents',
  tomatoR: 'tomato-relief',
  eggplantR: 'eggplant-relief',
  carrotR: 'carrot-relief',
  fishInR: 'fish-relief',
  cheeseR: 'cheese-relief',
  carrotSkinR: 'carrot-skin-relief',
  onionSkinR: 'onion-skin-relief',
  fishSkinR: 'fish-skin-relief',
  onionR: 'onion-relief',
} as const;
export type Textures = Record<keyof typeof FILES | keyof typeof RELIEFS, THREE.Texture>;
/** `ready` is called with each picture as it arrives. */
export async function loadTextures(base: string, ready: (t: THREE.Texture) => void): Promise<Textures> {
  const l = new THREE.TextureLoader(),
    get = async ([k, f]: [string, string], colour: boolean): Promise<[string, THREE.Texture]> => {
      const t = await l.loadAsync(`${base}${f}.webp`);
      t.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.anisotropy = 4;
      if (/cheese|Skin/.test(k)) t.wrapS = t.wrapT = THREE.RepeatWrapping;
      ready(t);
      return [k, t];
    };
  return Object.fromEntries(
    await Promise.all([
      ...Object.entries(FILES).map((e) => get(e, true)),
      ...Object.entries(RELIEFS).map((e) => get(e, false)),
    ]),
  ) as Textures;
}

type Finish = {
  color?: string;
  map?: THREE.Texture;
  rough: number;
  coat?: number;
  metal?: number;
  glow?: string;
  glowBy?: number;
  vertex?: boolean;
  cut?: boolean;
  normal?: THREE.Texture;
  bump?: number;
  /** real depth of the face, in board units */ deep?: number;
  /** or a slice picture carried along the food's core */ grain?: Grain;
  both?: boolean;
  shine?: number;
};

/** The mockup's finishes, one per material name used in the art files. */
export class Materials {
  private made = new Map<string, THREE.Material>();
  private list: Record<string, Finish>;
  constructor(
    t: Textures,
    private mirror: THREE.Texture,
  ) {
    this.list = {
      egg: { map: t.eggplantSkin, rough: 0.24, coat: 1 },
      stalk: { vertex: true, rough: 0.5, coat: 0.12 },
      eggplantInside: {
        map: t.eggplant,
        rough: 0.5,
        coat: 0.1,
        normal: t.eggplantR,
        grain: { deep: 0.03, cell: 0.11, spin: 1, close: 0.07 },
      },
      tom: { map: t.tomatoSkin, rough: 0.2, coat: 0.9, glow: '#ff2a10', glowBy: 0.035 },
      tomatoInside: {
        map: t.tomato,
        rough: 0.24,
        coat: 0.75,
        glow: '#ff5030',
        glowBy: 0.02,
        normal: t.tomatoR,
        bump: 1.1,
        grain: { deep: 0.15, spin: 0.04, close: 0.24, seeds: 0.052 },
      },
      carrot: {
        map: t.carrotSkin,
        rough: 0.34,
        coat: 0.45,
        glow: '#ff6a10',
        glowBy: 0.03,
        normal: t.carrotSkinR,
        bump: 0.8,
      },
      carrotInside: {
        map: t.carrot,
        rough: 0.42,
        coat: 0.25,
        normal: t.carrotR,
        grain: { deep: 0.03, cell: 0.3, spin: 1, close: 0.02 },
      },
      cheese: { map: t.cheese, rough: 0.42, coat: 0.18, glow: '#ffc83c', glowBy: 0.04, normal: t.cheeseR, deep: 0.1 },
      rind: { color: '#d98a1e', rough: 0.45 },
      scal: { map: t.onionSkin, vertex: true, rough: 0.34, coat: 0.35, both: true, normal: t.onionSkinR },
      onionInside: {
        map: t.onion,
        rough: 0.4,
        coat: 0.25,
        cut: true,
        both: true,
        normal: t.onionR,
        grain: { deep: 0.02, cell: 0.5, spin: 1, close: 0.012 },
      },
      root: { color: '#e6dcbd', rough: 0.8 },
      fish: { map: t.fishSkin, rough: 0.24, metal: 0.25, coat: 0.7, normal: t.fishSkinR, bump: 0.8 },
      fishInside: {
        map: t.fishIn,
        rough: 0.3,
        coat: 0.5,
        normal: t.fishInR,
        grain: { deep: 0.035, cell: 0.35, spin: 0, base: 0.25, close: 0.04 },
      },
      fin: { color: '#3f7f9c', rough: 0.45, coat: 0.2, both: true },
      eyew: { color: '#e9e2c4', rough: 0.1, coat: 1 },
      eyeb: { color: '#0b0d12', rough: 0.08, coat: 1 },
      steel: { map: t.blade, normal: t.dents, bump: 1, rough: 0.2, metal: 1, coat: 0.25, shine: 1.3 },
      lacquer: { color: '#1f45b8', rough: 0.18, coat: 1 },
      brass: { color: '#e3ae48', rough: 0.18, metal: 1, shine: 1.2 },
      radiob: { color: '#e8573f', rough: 0.24, coat: 0.8 },
      grille: { color: '#f2ead8', rough: 0.4 },
      dark: { color: '#2a2320', rough: 0.5 },
      led: { color: '#8cf08a', rough: 0.2, coat: 1 },
      enamel: { color: '#f4f3ec', rough: 0.14, coat: 1, both: true },
      cobalt: { color: '#1f45b8', rough: 0.16, coat: 1 },
      paper: { color: '#fbf8ef', rough: 0.8 },
      ruled: { color: '#9fc0d8', rough: 0.8 },
      cel: { color: '#1c2f3a', rough: 0.17, coat: 1 },
    };
  }
  /** A speck of every material. Drawing them once while loading prepares the graphics card, so the first cut does not stutter. */
  samples(): THREE.Group {
    const g = new THREE.Group();
    Object.keys(this.list).forEach((name, i) => {
      const geo = new THREE.PlaneGeometry(0.02, 0.02);
      geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(12).fill(1), 3));
      const m = new THREE.Mesh(geo, this.get(name));
      m.position.set(-4 + (i % 10) * 0.8, -2 + Math.floor(i / 10), 0.5);
      m.castShadow = m.receiveShadow = true;
      g.add(m);
    });
    return g;
  }
  /** After the graphics card forgot everything, its pictures of the room are made again. */
  reflect(mirror: THREE.Texture): void {
    this.mirror = mirror;
    for (const m of this.made.values()) if (m instanceof THREE.MeshPhysicalMaterial && m.envMap) m.envMap = mirror;
  }
  get(name: string): THREE.Material {
    let m = this.made.get(name);
    if (!m) {
      const f = this.list[name];
      if (!f) throw new Error(`no material called ${name}`);
      const p = new THREE.MeshPhysicalMaterial({
        roughness: f.rough,
        metalness: f.metal ?? 0,
        clearcoat: f.coat ?? 0,
        clearcoatRoughness: 0.07,
        vertexColors: !!f.vertex,
        side: f.both ? THREE.DoubleSide : THREE.FrontSide,
      });
      if (f.color) p.color.set(f.color);
      if (f.map) p.map = f.map;
      if (f.normal) {
        p.normalMap = f.normal;
        p.normalScale.setScalar(f.bump ?? 1);
      }
      if (f.shine) {
        p.envMap = this.mirror;
        p.envMapIntensity = f.shine;
      }
      if (f.glow) {
        p.emissive.set(f.glow);
        p.emissiveIntensity = f.glowBy ?? 0;
      }
      if (f.cut) p.alphaTest = 0.5;
      if (name === 'ruled' || name === 'cobalt') {
        p.polygonOffset = true;
        p.polygonOffsetFactor = -3;
        p.polygonOffsetUnits = -6;
      }
      p.shadowSide = THREE.FrontSide;
      m = f.grain
        ? inKitchen(p, withGrain(f.grain))
        : f.deep
          ? inKitchen(p, withRelief(f.deep))
          : f.normal && name !== 'steel'
            ? inKitchen(p, withSlope)
            : inKitchen(p);
      if (f.deep ?? f.grain) {
        const key = p.customProgramCacheKey(),
          own = JSON.stringify(f.grain ?? f.deep);
        p.customProgramCacheKey = () => key + own;
      }
      m.name = name;
      this.made.set(name, m);
    }
    return m;
  }
}
