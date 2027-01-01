/**
 * Handwriting: every letter as the strokes of a pen. The paper labels are written with it, and art/letters.mjs sews the name on the towel along the same lines.
 * A small letter is 1 high and the line it stands on is 0. Strokes are split by |, and a point given twice makes a corner. First comes how much room the letter takes.
 */
const LETTERS: Record<string, string> = {
  a: '1.02 .76,.8 .48,.99 .15,.74 .08,.34 .3,.02 .6,.26 .78,.94 .78,.94 .76,.3 .94,.03',
  b: '.86 .12,2 .1,1 .1,.05|.11,.55 .4,.95 .74,.7 .68,.2 .38,0 .12,.12',
  c: '.86 .74,.84 .48,1 .15,.74 .08,.34 .34,0 .78,.18',
  d: '1 .72,.8 .45,.98 .12,.7 .08,.3 .32,.02 .6,.25 .75,.85|.82,2 .77,1 .76,.25 .92,.02',
  e: '.9 .12,.5 .5,.55 .76,.74 .54,1 .2,.82 .08,.4 .36,0 .82,.2',
  f: '.66 .78,1.84 .54,2 .34,1.7 .3,.9 .27,-.05|.02,1 .64,1.04',
  g: '.96 .76,.8 .48,.99 .15,.74 .08,.34 .3,.05 .6,.28 .78,.94 .78,.94 .76,0 .56,-.62 .1,-.5',
  h: '.9 .15,2 .12,1 .1,0|.11,.5 .36,.92 .62,.88 .7,.5 .73,.02',
  i: '.38 .15,.98 .13,.4 .18,.02|.2,1.42 .23,1.46',
  j: '.42 .3,.98 .28,0 .1,-.6 -.12,-.5|.34,1.42 .37,1.46',
  k: '.8 .15,2 .12,1 .1,0|.68,1 .15,.48 .15,.48 .74,0',
  l: '.36 .15,2 .12,.8 .2,.02',
  m: '1.24 .12,1 .12,.5 .1,0|.11,.5 .31,.92 .5,.88 .56,.5 .56,.02|.56,.5 .78,.92 .98,.86 1.04,.5 1.08,.02',
  n: '.9 .12,1 .12,.5 .1,0|.11,.5 .36,.92 .62,.88 .69,.5 .73,.02',
  o: '.9 .5,.98 .16,.8 .08,.4 .34,.01 .7,.25 .76,.68 .48,.99 .36,.93',
  p: '.86 .12,.98 .1,0 .07,-.75|.11,.55 .4,.96 .74,.7 .68,.2 .38,0 .12,.12',
  q: '.94 .76,.8 .48,.99 .15,.74 .08,.34 .3,.02 .6,.26 .78,.94 .78,.94 .77,0 .76,-.75',
  r: '.64 .12,1 .12,.5 .1,0|.11,.45 .3,.86 .62,.93',
  s: '.74 .64,.84 .4,1 .16,.82 .32,.56 .58,.36 .5,.06 .28,0 .05,.14',
  t: '.72 .36,1.6 .31,.8 .33,.15 .5,.01 .7,.14|.02,1.04 .66,1.1',
  u: '.98 .1,.98 .1,.38 .32,.02 .6,.25 .72,.95 .72,.95 .71,.3 .88,.02',
  v: '.8 .06,.98 .36,.02 .36,.02 .74,1.03',
  w: '1.16 .05,.98 .28,.03 .28,.03 .56,.8 .56,.8 .8,.03 .8,.03 1.1,1.03',
  x: '.78 .08,.96 .7,.02|.68,1 .04,0',
  y: '.84 .08,.98 .42,.14|.78,1 .42,.1 .1,-.7',
  z: '.8 .08,.95 .68,.97 .68,.97 .06,.03 .06,.03 .74,.04',
  A: '1.34 .04,0 .62,1.9 .62,1.9 1.2,0|.26,.66 .98,.7',
  B: '1.1 .16,1.86 .12,.02|.1,1.84 .7,1.84 .8,1.4 .4,1 .18,1 .18,1 .8,.92 .96,.4 .6,.02 .08,.04',
  C: '1.18 1.06,1.56 .72,1.9 .28,1.6 .1,.95 .26,.25 .68,0 1.12,.34',
  D: '1.24 .16,1.86 .12,.02|.06,1.84 .6,1.82 1.08,1.1 .9,.35 .4,.02 .06,.04',
  E: '1 .88,1.84 .16,1.86 .16,1.86 .12,.04 .12,.04 .88,.06|.15,.98 .74,1',
  F: '.94 .86,1.86 .16,1.84 .16,1.84 .1,0|.14,.96 .7,.98',
  G: '1.28 1.08,1.56 .72,1.9 .28,1.6 .1,.95 .28,.22 .7,0 1.08,.3 1.1,.85 1.1,.85 .68,.84',
  H: '1.24 .16,1.88 .1,0|1.1,1.9 1.04,0|.12,.94 1.06,1',
  J: '.86 .2,1.86 .8,1.88|.56,1.86 .56,.5 .36,.02 .04,.3',
  K: '1.12 .16,1.88 .1,0|.98,1.86 .14,.86 .14,.86 1.04,0',
  L: '.94 .16,1.88 .1,.06 .1,.06 .84,.04',
  N: '1.3 .1,0 .16,1.86 .16,1.86 1.08,.02 1.08,.02 1.14,1.9',
  O: '1.34 .7,1.88 .22,1.55 .1,.85 .36,.1 .8,.06 1.18,.6 1.16,1.35 .76,1.88 .56,1.84',
  P: '1.04 .16,1.86 .1,0|.06,1.82 .66,1.86 .92,1.4 .64,.95 .14,.9',
  Q: '1.34 .7,1.88 .22,1.55 .1,.85 .36,.1 .8,.06 1.18,.6 1.16,1.35 .76,1.88 .56,1.84|.78,.45 1.26,-.12',
  R: '1.12 .16,1.86 .1,0|.06,1.82 .66,1.86 .9,1.42 .62,1 .16,.94 .16,.94 1.02,0',
  T: '1.08 .04,1.84 1.06,1.88|.56,1.86 .52,0',
  U: '1.24 .12,1.88 .1,.6 .5,.01 .96,.4 1.1,1.9 1.1,1.9 1.06,.02',
  V: '1.16 .06,1.88 .56,.02 .56,.02 1.12,1.92',
  X: '1.16 .1,1.86 1.04,0|1.02,1.9 .04,0',
  Y: '1.08 .06,1.88 .56,.95|1.06,1.9 .56,.95 .5,0',
  Z: '1.12 .1,1.84 1,1.86 1,1.86 .06,.04 .06,.04 1.06,.06',
  I: '.66 .29,1.88 .26,.02|.04,1.86 .54,1.9|.02,.02 .52,0',
  M: '1.46 .1,0 .2,1.86 .2,1.86 .68,.55 .68,.55 1.18,1.88 1.18,1.88 1.3,0',
  S: '1.06 .92,1.58 .6,1.9 .2,1.58 .36,1.1 .8,.76 .85,.25 .5,0 .08,.26',
  W: '1.68 .04,1.88 .42,.03 .42,.03 .86,1.4 .86,1.4 1.24,.03 1.24,.03 1.68,1.92',
  "'": '.26 .16,1.98 .1,1.56',
  '×': '.86 .1,1.05 .72,.35|.7,1.08 .08,.32',
  0: '.98 .45,1.75 .1,1.3 .1,.5 .42,0 .8,.5 .82,1.25 .5,1.74 .36,1.66',
  1: '.62 .1,1.35 .4,1.75 .4,1.75 .38,0',
  2: '.98 .1,1.35 .4,1.75 .75,1.4 .5,.7 .06,.04 .06,.04 .86,.06',
  3: '.95 .12,1.55 .45,1.76 .75,1.4 .38,.95 .38,.95 .82,.6 .5,.02 .06,.2',
  4: '1 .55,1.75 .08,.6 .08,.6 .92,.62|.7,1.1 .68,0',
  5: '.95 .78,1.74 .2,1.72 .2,1.72 .14,1 .5,1.1 .84,.6 .5,.02 .06,.18',
  6: '.95 .7,1.72 .25,1.1 .1,.45 .42,0 .8,.4 .5,.9 .16,.6',
  7: '.88 .06,1.7 .82,1.72 .82,1.72 .32,0',
  8: '.95 .72,1.5 .42,1.75 .16,1.4 .45,.95 .8,.45 .45,0 .1,.4 .45,.92 .74,1.45',
  9: '.9 .76,1.35 .4,1.74 .1,1.25 .4,.85 .76,1.3 .76,1.3 .68,0',
};
LETTERS['é'] = `${LETTERS.e}|.42,1.3 .7,1.62`;

export type Stroke = [number, number][];
/** The strokes of a text, a little different for every letter, and how wide it is. Accents it cannot write lose their accent; nothing when a letter is missing above. */
export function write(text: string, wobble = 1): { strokes: Stroke[]; width: number } | null {
  let seed = [...text].reduce((a, c) => (a * 31 + c.codePointAt(0)!) % 2147483647, 7);
  const rnd = (): number => {
      seed = (seed * 16807) % 2147483647;
      return (seed / 2147483647 - 0.5) * wobble;
    },
    strokes: Stroke[] = [];
  let x = 0;
  for (const c of text) {
    if (c === ' ') {
      x += 0.52;
      continue;
    }
    const all = LETTERS[c] ?? LETTERS[c.normalize('NFD')[0]!];
    if (!all) return null;
    const cut = all.indexOf(' '),
      size = 1 + rnd() * 0.1,
      up = rnd() * 0.1,
      lean = 0.07 + rnd() * 0.07;
    for (const one of all.slice(cut + 1).split('|')) {
      const p = one.split(' ').map((q): [number, number] => {
        const [a, b] = q.split(',').map(Number) as [number, number];
        return [a, b];
      });
      const moved = p.map(([a, b], i): [number, number] => {
        const same = i > 0 && p[i - 1]![0] === a && p[i - 1]![1] === b;
        return same ? [NaN, 0] : [x + (a + b * lean) * size + rnd() * 0.05, b * size + up + rnd() * 0.05];
      });
      moved.forEach((q, i) => {
        if (Number.isNaN(q[0])) moved[i] = [...moved[i - 1]!];
      });
      strokes.push(smooth(moved));
    }
    x += (Number(all.slice(0, cut)) + 0.1) * size + rnd() * 0.05;
  }
  return { strokes, width: x };
}
/** A flowing line through the points, in short steps. */
function smooth(p: Stroke): Stroke {
  const out: Stroke = [p[0]!];
  for (let i = 0; i + 1 < p.length; i++) {
    const b = p[i]!,
      c = p[i + 1]!,
      long = Math.hypot(c[0] - b[0], c[1] - b[1]);
    if (long < 1e-6) continue;
    const a = p[i - 1] ?? b,
      d = p[i + 2] ?? c,
      n = Math.max(2, Math.ceil(long / 0.05));
    for (let k = 1; k <= n; k++) {
      const t = k / n,
        at = (j: 0 | 1): number =>
          0.5 *
          (2 * b[j] +
            (c[j] - a[j]) * t +
            (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t +
            (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t * t * t);
      out.push([at(0), at(1)]);
    }
  }
  return out;
}

/** Writes with a pen: heavier going down and where it lands, lighter going up. `x` is the middle, `y` the line, `size` the height of a small letter. `thin` is the thinnest line that still reads. Returns the height a small letter got, or 0 when it cannot write the text. */
export function pen(
  g: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  size: number,
  room: number,
  thin = 0,
): number {
  const t = write(text);
  if (!t) return 0;
  const s = Math.min(size, room / t.width),
    left = x - (t.width * s) / 2;
  g.lineCap = g.lineJoin = 'round';
  t.strokes.forEach((line, n) => {
    let w = 0.22;
    for (let i = 1; i < line.length; i++) {
      const [ax, ay] = line[i - 1]!,
        [bx, by] = line[i]!,
        down = (ay - by) / (Math.hypot(bx - ax, by - ay) || 1),
        want = 0.18 + 0.035 * down + 0.012 * Math.sin(i * 0.7 + n * 2);
      w += (want - w) * 0.3;
      g.lineWidth = Math.max(w * s, thin);
      g.beginPath();
      g.moveTo(left + ax * s, y - ay * s);
      g.lineTo(left + bx * s, y - by * s);
      g.stroke();
    }
  });
  return s;
}
