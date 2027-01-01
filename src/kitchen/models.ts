import type { Solid } from './cut/solid';

interface Part {
  lo: number[];
  hi: number[];
  mats: [string, number][];
  pos: [number, number];
  tri: [number, number];
  cor: [number, number];
  nor: [number, number];
  uv?: [number, number];
  col?: [number, number];
  closed: boolean;
}
export type Models = Record<string, Solid[]>;

const LINEAR = Float32Array.from({ length: 256 }, (_, i) => {
  const v = i / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
});

/** Unpacks the shapes written by art/export.py. `inside` is filled in later from each ingredient's profile. */
export function readModels(index: Record<string, Part[]>, bin: ArrayBuffer): Models {
  const out: Models = {};
  for (const [name, parts] of Object.entries(index))
    out[name] = parts.map((p) => {
      const q = new Uint16Array(bin, p.pos[0], p.pos[1]),
        pos = new Float32Array(p.pos[1]);
      for (let i = 0; i < pos.length; i++) {
        const k = i % 3;
        pos[i] = p.lo[k]! + ((p.hi[k]! - p.lo[k]!) * q[i]!) / 65535;
      }
      const tri = new Uint32Array(new Uint16Array(bin, p.tri[0], p.tri[1])),
        cor = new Uint16Array(bin, p.cor[0], p.cor[1]),
        n8 = new Int8Array(bin, p.nor[0], p.nor[1]);
      const uvs = p.uv && new Float32Array(bin, p.uv[0], p.uv[1]),
        cols = p.col && new Uint8Array(bin, p.col[0], p.col[1]);
      const nor = new Float32Array(cor.length * 3),
        uv = new Float32Array(cor.length * 2),
        col = cols ? new Float32Array(cor.length * 3) : null;
      for (let i = 0; i < cor.length; i++) {
        const c = cor[i]!;
        for (let k = 0; k < 3; k++) {
          nor[i * 3 + k] = n8[c * 3 + k]! / 127;
          if (col && cols) col[i * 3 + k] = LINEAR[cols[c * 3 + k]!]!;
        }
        if (uvs) {
          uv[i * 2] = uvs[c * 2]!;
          uv[i * 2 + 1] = uvs[c * 2 + 1]!;
        }
      }
      const mat = new Uint8Array(tri.length / 3);
      let at = 0;
      p.mats.forEach(([, n], m) => {
        mat.fill(m, at, at + n);
        at += n;
      });
      return { pos, tri, nor, uv, col, mat, mats: p.mats.map((m) => m[0]), inside: p.mats[0]![0] };
    });
  return out;
}
