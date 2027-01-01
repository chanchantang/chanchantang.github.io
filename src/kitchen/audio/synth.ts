import type { Random } from '../random';

/**
 * Kitchen sounds built from short pushes and noise. They share one knife, one board and one small room:
 * a soft, clear first contact, a warm body that is gone quickly, and nothing that rings, hisses or rumbles.
 * Cheese and green onion are the measure for all the others. Do not change them: the owner likes them as they are.
 * Each recipe is a pure function: same random numbers in, same sound out.
 */
export const RATE = 44100;
type Recipe = (r: Random) => Float32Array;
const TAU = Math.PI * 2;
const blank = (s: number): Float32Array => new Float32Array(Math.ceil(s * RATE));

/**
 * Something struck. A very short push sets a few parts of the material moving, and each dies away almost at once.
 * The push is partly noise and the parts are heavily damped, so it is heard as wood or tile and never as a note.
 */
function struck(
  out: Float32Array,
  at: number,
  push: number,
  parts: readonly (readonly [hz: number, gain: number, fade: number])[],
  r: Random,
): void {
  const i0 = Math.floor(at * RATE),
    n = Math.max(8, Math.floor(push * RATE)),
    x = new Float32Array(n);
  for (let i = 0; i < n; i++) x[i] = (Math.sin((Math.PI * i) / n) ** 2 * (1 + 2.2 * (r.next() * 2 - 1)) * 2) / n;
  const size = 1 + r.range(-0.07, 0.07);
  for (const [hz, gain, fade] of parts) {
    const f = hz * size * (1 + r.range(-0.05, 0.05)),
      k = Math.exp(-1 / (fade * r.range(0.85, 1.15) * RATE)),
      c = 2 * k * Math.cos((TAU * f) / RATE),
      scale = (gain * TAU * f) / RATE;
    let a = 0,
      b = 0;
    for (let i = i0; i < out.length && i - i0 < fade * 9 * RATE; i++) {
      const y = c * a - k * k * b + (i - i0 < n ? x[i - i0]! : 0);
      b = a;
      a = y;
      out[i]! += y * scale;
    }
  }
}
/** Noise through a moving band-pass filter. `env` runs 0 to 1 over the length. */
function noise(
  out: Float32Array,
  at: number,
  length: number,
  gain: number,
  hz: (u: number) => number,
  q: number,
  env: (u: number) => number,
  r: Random,
): void {
  let low = 0,
    band = 0,
    dull = 0;
  const i0 = Math.floor(at * RATE),
    n = Math.floor(length * RATE);
  for (let i = 0; i < n && i0 + i < out.length; i++) {
    const u = i / n,
      f = 2 * Math.sin((Math.PI * Math.min(9000, hz(u))) / RATE),
      x = r.next() * 2 - 1;
    low += f * band;
    const high = x - low - band / q;
    band += f * high;
    dull += Math.min(1, f * 1.7) * (band - dull);
    out[i0 + i]! += dull * gain * 1.5 * env(u);
  } // the last step takes the hiss off
}
/** Fibres giving way: many tiny snaps at random moments, a few of them much louder than the rest. */
function crunch(
  out: Float32Array,
  at: number,
  length: number,
  count: number,
  gain: number,
  hz: readonly [number, number],
  r: Random,
): void {
  for (let i = 0; i < count; i++) {
    const u = r.next() ** 1.4,
      loud = 0.15 + 0.85 * r.next() ** 3;
    noise(
      out,
      at + u * length,
      r.range(0.0015, 0.005),
      gain * loud * (1 - 0.6 * u),
      () => hz[0] * (hz[1] / hz[0]) ** r.next(),
      0.8,
      hit(0.1, 4),
      r,
    );
  }
}
/** A small room: a few faint, dull reflections, so nothing sounds as if it happened in a vacuum. */
function room(o: Float32Array, amount = 1): Float32Array {
  const dry = o.slice();
  let low = 0;
  const soft = dry.map((v) => (low += 0.22 * (v - low)));
  for (const [t, g] of [
    [0.0071, 0.2],
    [0.0113, 0.15],
    [0.0179, 0.11],
    [0.0267, 0.07],
    [0.0391, 0.045],
  ] as const) {
    const d = Math.floor(t * RATE);
    for (let i = d; i < o.length; i++) o[i]! += soft[i - d]! * g * amount;
  }
  return o;
}
/** Takes away what lies under `hz`. Small speakers cannot play it, and on large ones it is only rumble. */
function lean(o: Float32Array, hz: number): Float32Array {
  const k = Math.exp((-TAU * hz) / RATE);
  for (let pass = 0; pass < 2; pass++) {
    let y = 0,
      before = 0;
    for (let i = 0; i < o.length; i++) {
      const x = o[i]!;
      o[i] = y = k * (y + x - before);
      before = x;
    }
  }
  return o;
}
/** Juice: small bubbles that close, each a soft blip that rises a little and is gone before it can become a note. */
function bubbles(
  out: Float32Array,
  from: number,
  to: number,
  count: number,
  gain: number,
  hz: readonly [number, number],
  r: Random,
): void {
  for (let b = 0; b < count; b++) {
    const u = (b + r.next()) / count,
      i0 = Math.floor((from + (to - from) * u) * RATE),
      f = r.range(hz[0], hz[1]),
      fade = r.range(0.0025, 0.005),
      loud = gain * (1 - 0.65 * u) * r.range(0.4, 1);
    let turn = 0;
    for (let i = 0; i < fade * 7 * RATE && i0 + i < out.length; i++) {
      const t = i / RATE;
      turn += (TAU * f * (1 + 14 * t)) / RATE;
      out[i0 + i]! += Math.sin(turn) * loud * Math.min(1, t / 0.0015) * Math.exp(-t / fade);
    }
  }
}
const hit =
  (rise: number, fall: number) =>
  (u: number): number =>
    Math.min(1, u / rise) * Math.exp(-u * fall);

/**
 * A thick plank that has been struck. What makes it wood is that every part of it dies away after about the same number of swings,
 * so the low body rings on a little, hollow and warm, while everything above it is gone at once.
 * `ring` under 1 is a plank with something soft lying on it.
 */
function plank(o: Float32Array, at: number, gain: number, push: number, r: Random, size = 1, ring = 1): void {
  const own = size * r.range(0.95, 1.05);
  struck(
    o,
    at,
    push,
    (
      [
        [112, 0.5],
        [176, 1],
        [243, 0.85],
        [331, 0.8],
        [452, 0.5],
        [608, 0.3],
        [845, 0.15],
        [1180, 0.06],
      ] as const
    ).map(([hz, g]) => [hz * own, g * gain, (5.6 * ring) / (hz * own)] as const),
    r,
  );
}
/**
 * The edge meeting the board: a short, tight tock with a tiny touch of steel, and the heel of the blade settling a moment after.
 * The owner chose this one of nine ("Tighter"). It is heard when the knife meets wood, not under food.
 */
const knock: Recipe = (r) => {
  const o = blank(0.2);
  plank(o, 0, 1, 0.0019, r, 1.04, 0.48);
  plank(o, r.range(0.014, 0.021), 0.12, 0.0021, r, 1.3, 0.48);
  struck(
    o,
    0.0004,
    0.0003,
    [
      [1500, 0.2, 0.0022],
      [2300, 0.168, 0.0015],
      [3500, 0.088, 0.001],
    ],
    r,
  );
  return room(o, 0.54);
};
/** Glazed tile lying on stone: a small, full tock. Many parts close together and all short, so that none of them is heard as a ring. */
const counter: Recipe = (r) => {
  const o = blank(0.12);
  struck(
    o,
    0,
    0.0011,
    [
      [205, 0.5, 0.0105],
      [318, 0.55, 0.008],
      [467, 0.5, 0.006],
      [705, 0.42, 0.004],
      [1040, 0.32, 0.0026],
      [1580, 0.2, 0.0016],
      [2450, 0.1, 0.001],
    ],
    r,
  );
  noise(o, 0, 0.005, 0.12, () => 1900, 0.7, hit(0.1, 4), r);
  return lean(room(o), 80);
};

const cuts = {
  /** tomato: the tight skin pops, the flesh parts under the blade, and a little juice closes behind it */
  wet: (r) => {
    const o = blank(0.24);
    struck(
      o,
      0,
      0.0014,
      [
        [262, 0.7, 0.008],
        [415, 0.6, 0.0052],
        [730, 0.3, 0.0026],
      ],
      r,
    );
    crunch(o, 0, 0.008, 6, 0.14, [700, 1600], r);
    noise(o, 0.004, 0.17, 0.7, (u) => 390 - 180 * u, 0.8, hit(0.1, 3.8), r);
    struck(
      o,
      0.004,
      0.005,
      [
        [118, 0.42, 0.022],
        [176, 0.34, 0.015],
      ],
      r,
    );
    bubbles(o, 0.016, 0.1, 6, 0.06, [230, 390], r);
    return lean(room(o, 0.5), 85);
  },
  /** eggplant: the skin gives with a small crisp sound, and the blade sinks into something dense and spongy */
  soft: (r) => {
    const o = blank(0.15);
    crunch(o, 0, 0.014, 11, 0.34, [800, 2300], r);
    noise(o, 0, 0.085, 0.95, (u) => 640 - 290 * u, 0.75, hit(0.07, 5), r);
    struck(
      o,
      0.002,
      0.003,
      [
        [142, 0.36, 0.014],
        [238, 0.34, 0.0095],
        [395, 0.18, 0.0055],
      ],
      r,
    );
    return lean(room(o, 0.7), 85);
  },
  /** carrot: it holds, then snaps, and the last fibres follow */
  crack: (r) => {
    const o = blank(0.14);
    crunch(o, 0, 0.007, 14, 1.35, [1200, 3600], r);
    crunch(o, 0.006, 0.034, 22, 1, [950, 3200], r);
    noise(o, 0.001, 0.026, 0.65, (u) => 1350 - 650 * u, 0.7, hit(0.05, 5), r);
    const after = r.range(0.013, 0.02); // it never gives way all at once
    for (const [t, g] of [
      [0.001, 1],
      [after, 0.38],
    ] as const)
      struck(
        o,
        t,
        0.0009,
        [
          [218, 0.26 * g, 0.0105],
          [347, 0.34 * g, 0.0074],
          [545, 0.42 * g, 0.005],
          [880, 0.48 * g, 0.0033],
          [1480, 0.42 * g, 0.0019],
          [2400, 0.28 * g, 0.0011],
        ],
        r,
      );
    return lean(room(o), 90);
  },
  /** cheese: heavy and dull */
  thud: (r) => {
    const o = blank(0.17);
    noise(o, 0, 0.09, 0.8, (u) => 300 - 150 * u, 0.7, hit(0.14, 4.5), r);
    struck(
      o,
      0.004,
      0.004,
      [
        [95, 0.5, 0.02],
        [165, 0.45, 0.013],
        [310, 0.25, 0.007],
      ],
      r,
    );
    crunch(o, 0, 0.05, 10, 0.3, [400, 900], r);
    return room(o, 0.5);
  },
  /** green onion: crisp and light */
  tick: (r) => {
    const o = blank(0.08);
    crunch(o, 0, 0.02, 20, 0.95, [1700, 4200], r);
    noise(o, 0, 0.014, 0.5, () => 2200, 0.7, hit(0.05, 5), r);
    return room(o, 0.6);
  },
  /** fish: a blade pressed through something heavy and wet, a few scales first, and the bone giving in the middle */
  slide: (r) => {
    const o = blank(0.32);
    struck(
      o,
      0,
      0.005,
      [
        [112, 0.5, 0.024],
        [168, 0.45, 0.017],
        [262, 0.24, 0.01],
      ],
      r,
    );
    crunch(o, 0, 0.055, 13, 0.2, [380, 950], r);
    noise(
      o,
      0,
      0.24,
      0.9,
      (u) => 315 - 140 * u,
      0.75,
      (u) => Math.min(1, u * 9) * (1 - u) ** 2,
      r,
    );
    bubbles(o, 0.03, 0.15, 6, 0.05, [190, 320], r);
    struck(
      o,
      r.range(0.09, 0.112),
      0.0016,
      [
        [138, 0.17, 0.016],
        [236, 0.17, 0.01],
        [430, 0.11, 0.005],
        [760, 0.05, 0.0024],
      ],
      r,
    );
    return lean(room(o, 0.6), 80);
  },
} satisfies Record<string, Recipe>;
const others = {
  /** the fish landing on wood: loose wet skin claps, the weight follows, and the board answers shortly */
  slap: (r) => {
    const o = blank(0.2);
    noise(o, 0, 0.018, 0.5, (u) => 520 - 200 * u, 0.7, hit(0.1, 4), r);
    noise(o, 0.002, 0.085, 0.63, (u) => 300 - 140 * u, 0.75, hit(0.06, 4.8), r);
    plank(o, 0.002, 0.55, 0.0025, r, 1.03, 0.27);
    const tail = r.range(0.034, 0.05); // and then its tail
    noise(o, tail, 0.05, 0.3, (u) => 340 - 150 * u, 0.8, hit(0.1, 4.5), r);
    return lean(room(o, 0.7), 75);
  },
  /** the board giving a little: a dry creak, in which wood catches and slips, each time a little later */
  strain: (r) => {
    const o = blank(0.2);
    let t = 0.002,
      gap = r.range(0.0045, 0.006);
    for (let i = 0; i < 11; i++) {
      const g = Math.sin((Math.PI * (i + 1.2)) / 13) * r.range(0.55, 1);
      struck(
        o,
        t,
        0.0008,
        [
          [215, 0.34 * g, 0.0085],
          [372, 0.42 * g, 0.006],
          [610, 0.36 * g, 0.004],
          [985, 0.26 * g, 0.0025],
          [1620, 0.13 * g, 0.0015],
        ],
        r,
      );
      t += gap * r.range(0.6, 1.45);
      gap *= 1.09;
    }
    crunch(o, 0, 0.09, 8, 0.22, [500, 1700], r);
    plank(o, 0.002, 0.3, 0.004, r, 0.8, 0.6);
    return lean(room(o), 80);
  },
  /** and breaking in two: one big crack, a tear that runs along the board, and both halves coming to rest */
  snap: (r) => {
    const o = blank(0.62);
    for (const [t, g] of [
      [0, 1],
      [r.range(0.007, 0.011), 0.6],
      [r.range(0.021, 0.03), 0.4],
    ] as const)
      struck(
        o,
        t,
        0.0009,
        [
          [126, 0.75 * g, 0.03],
          [205, 0.9 * g, 0.021],
          [330, 0.85 * g, 0.014],
          [540, 0.75 * g, 0.0085],
          [890, 0.6 * g, 0.005],
          [1500, 0.42 * g, 0.0028],
          [2500, 0.24 * g, 0.0016],
        ],
        r,
      );
    crunch(o, 0, 0.05, 30, 0.85, [700, 2800], r);
    crunch(o, 0.03, 0.13, 40, 1.3, [500, 2200], r);
    crunch(o, 0.12, 0.15, 34, 1.9, [420, 1700], r);
    noise(o, 0.01, 0.26, 0.4, (u) => 850 - 450 * u, 0.7, hit(0.05, 2.6), r);
    for (const [t, g] of [
      [0.245, 0.42],
      [0.3, 0.3],
      [0.37, 0.12],
    ] as const)
      plank(o, t + r.range(-0.01, 0.01), g, 0.0035, r, 0.85, 0.7);
    return lean(room(o, 1.2), 70);
  },
  knock,
  counter,
  /** whole food put down on the board: short and neat, one clear tap. The owner chose this one of nine ("Dry"). */
  land: (r) => {
    const o = blank(0.16);
    noise(o, 0, 0.03, 0.225, (u) => 420 - 190 * u, 0.75, hit(0.1, 4.2), r);
    plank(o, 0.001, 0.9, 0.0025, r, 1.08, 0.25);
    return lean(room(o, 0.7), 75);
  },
} satisfies Record<string, Recipe>;
export type SoundName = keyof typeof cuts | keyof typeof others;
export const SOUNDS: Readonly<Record<SoundName, Recipe>> = { ...cuts, ...others };

/** How loud a sound seems, in dB: its loudest 60 ms, with low rumble taken off and the range the ear is keenest on lifted. */
export function loudness(a: Float32Array): number {
  let high = 0,
    low = 0,
    before = 0,
    sum = 0,
    most = 1e-9;
  const cut = Math.exp((-TAU * 100) / RATE),
    s = 1 - Math.exp((-TAU * 1500) / RATE),
    w = Math.floor(0.06 * RATE),
    e = new Float32Array(a.length);
  for (let i = 0; i < a.length; i++) {
    high = cut * (high + a[i]! - before);
    before = a[i]!;
    low += s * (high - low);
    const v = high + 0.58 * (high - low);
    e[i] = v * v;
    sum += e[i]!;
    if (i >= w) sum -= e[i - w]!;
    most = Math.max(most, sum / w);
  }
  return 10 * Math.log10(most);
}
export const LEVEL = -20;
/** Brings every sound to the same loudness, so the volumes set elsewhere mean what they say, and guarantees a clean start and end. */
export function finish(a: Float32Array): Float32Array {
  let peak = 1e-6;
  for (const v of a) peak = Math.max(peak, Math.abs(v));
  let k = 0.8 / peak;
  const fade = Math.min(a.length, Math.floor(0.012 * RATE)),
    out = new Float32Array(a.length);
  // short clicks need a harder push than long rubs, and the soft ceiling bends the result, so close in on it
  for (let n = 0; n < 4; n++) {
    for (let i = 0; i < a.length; i++) out[i] = 0.92 * Math.tanh(a[i]! * k);
    k *= 10 ** ((LEVEL - loudness(out)) / 20);
  }
  for (let i = 0; i < a.length; i++) out[i] = 0.92 * Math.tanh(a[i]! * k);
  for (let i = 0; i < fade; i++) out[out.length - 1 - i]! *= i / fade;
  out[0] = 0;
  return out;
}
