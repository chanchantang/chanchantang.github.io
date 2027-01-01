import { beforeAll, describe, expect, it } from 'vitest';
import { Physics } from '../../src/kitchen/physics/world';
import { EFFORT, Governor, levelFor, SHARP, type Level, type Verdict } from '../../src/kitchen/quality';
import { cuttable, make, run } from './bench';

beforeAll(() => Physics.load());

/** A made-up device. `gpu` and `cpu` are the seconds a frame takes at a level, `beat` the seconds between two refreshes of its screen. */
interface Fake {
  beat?: number;
  gpu?: (l: Level) => number;
  cpu?: (l: Level) => number;
  /** the share of the processor's work that is left when nothing is drawn */ idle?: number;
}
const HZ60 = 1 / 60;
/** Plays a device to a governor for a while. In every third second nobody touches anything. */
function play(
  g: Governor,
  { beat = HZ60, gpu = () => 0.004, cpu = () => 0.004, idle = 0.3 }: Fake,
  seconds: number,
): { said: Verdict[]; levels: string[]; away: number } {
  const said: Verdict[] = [],
    levels = [`${g.sharp}/${g.effort}`];
  let t = 0,
    silent = false,
    away = 0;
  const home = levels[0];
  while (t < seconds) {
    const work = cpu(g) * (silent ? idle : 1),
      gap = Math.max(1, Math.ceil(Math.max(work, silent ? 0 : gpu(g)) / beat - 1e-6)) * beat,
      quiet = Math.floor(t) % 3 === 2,
      v = silent ? g.hear(gap, work) : g.judge(gap, work, HZ60, !quiet);
    silent = quiet && g.curious;
    t += gap;
    if (v !== 'fine') said.push(v);
    const now = `${g.sharp}/${g.effort}`;
    if (now !== levels.at(-1)) levels.push(now);
    if (now !== home) away += gap;
  }
  return { said, levels, away };
}
/** Nobody touches anything for a while, on a device with next to nothing to do. Returns every level there was. */
function idle(g: Governor, hz: number, seconds: number): string[] {
  const levels = [`${g.sharp}/${g.effort}`];
  let last = 0,
    silent = false;
  for (let i = 1; i < seconds * hz; i++) {
    const gap = i / hz - last,
      listening = g.curious;
    if (!listening && g.tooSoon(gap)) continue;
    last = i / hz;
    if (silent) g.hear(gap, 0.003);
    else g.judge(gap, 0.003, g.rest, false);
    silent = listening;
    const now = `${g.sharp}/${g.effort}`;
    if (now !== levels.at(-1)) levels.push(now);
  }
  return levels;
}
const phone: Level = { sharp: 1, effort: 0 };

describe('the first guess for a device', () => {
  it('goes by what the device can do, not by its name', () => {
    expect(levelFor({ touch: false, memory: 8, cores: 12, widest: 16384 })).toEqual({ sharp: 0, effort: 0 });
    expect(levelFor({ touch: true, memory: 8, cores: 8, widest: 16384 })).toEqual({ sharp: 1, effort: 0 });
    expect(levelFor({ touch: true, memory: 2, cores: 8, widest: 8192 })).toEqual({ sharp: 2, effort: 1 });
    // Safari tells neither memory nor anything odd about its cores
    expect(levelFor({ touch: true, memory: undefined, cores: 4, widest: 16384 })).toEqual({ sharp: 1, effort: 0 });
  });
});
describe('keeping up', () => {
  it('leaves a quick device alone', () => {
    const g = new Governor({ sharp: 0, effort: 0 });
    expect(play(g, {}, 60).levels).toEqual(['0/0']);
    expect(play(g, { beat: 1 / 144 }, 60).levels).toEqual(['0/0']);
  });
  it('makes the picture less sharp when the graphics card is the slow part', () => {
    const g = new Governor(phone);
    play(g, { gpu: (l) => 0.03 * SHARP[l.sharp]!.pixels ** 2 * 0.44 }, 40);
    expect(g.sharp).toBe(2);
    expect(g.effort).toBe(0);
  });
  it('draws shadows less often, and keeps the picture sharp, when the processor is the slow part', () => {
    const g = new Governor(phone);
    play(g, { cpu: (l) => 0.008 + 0.012 / EFFORT[l.effort]!.contact }, 40);
    expect(g.sharp).toBe(1);
    expect(g.effort).toBe(1);
  });
  it('never blurs the picture for a busy processor, which it would not help', () => {
    const g = new Governor(phone);
    play(g, { cpu: () => 0.035 }, 120);
    expect(`${g.sharp}/${g.effort}`).toBe('1/2');
  });
  it('draws shadows as often as at the start again once there is fresh food, but keeps what the graphics card asked for', () => {
    const busy = new Governor(phone);
    play(busy, { cpu: () => 0.035 }, 20);
    expect(busy.fresh()).toBe('changed');
    expect(`${busy.sharp}/${busy.effort}`).toBe('1/0');
    const weak = new Governor(phone);
    play(weak, { gpu: (l) => (l.sharp < 2 ? 0.03 : 0.01) }, 20);
    expect(weak.fresh()).toBe('fine');
    expect(`${weak.sharp}/${weak.effort}`).toBe('2/0');
  });
  it('gets all of its beauty back after something else kept the device busy for a while', () => {
    const g = new Governor({ sharp: 0, effort: 0 });
    play(g, { gpu: () => 0.15 }, 3);
    expect(`${g.sharp}/${g.effort}`).toBe('3/2');
    play(g, {}, 90);
    expect(`${g.sharp}/${g.effort}`).toBe('0/0');
  });
  it('does not blame the device for a screen that refreshes 30 times a second', () => {
    const g = new Governor(phone),
      r = play(g, { beat: 1 / 30 }, 60);
    expect(`${g.sharp}/${g.effort}`).toBe('1/0');
    expect(r.away).toBe(0);
  });
  it('notices when a phone starts saving its battery in the middle of a visit, and takes back what it did', () => {
    const g = new Governor(phone);
    play(g, {}, 20);
    const r = play(g, { beat: 1 / 30 }, 30);
    expect(`${g.sharp}/${g.effort}`).toBe('1/0');
    expect(r.away).toBeLessThan(4);
  });
  it('does not take its own slowness for a slow screen', () => {
    const g = new Governor(phone);
    play(g, {}, 10);
    const r = play(g, { cpu: () => 0.06, idle: 0.5 }, 60); // even without drawing, physics alone misses every other refresh
    expect(`${g.sharp}/${g.effort}`).toBe('1/2');
    expect(r.levels.slice(1)).not.toContain('1/0');
  });
  it('is not impressed by a short hitch', () => {
    const g = new Governor(phone);
    play(g, {}, 10);
    play(g, { cpu: () => 0.3 }, 1.2);
    expect(play(g, {}, 20).levels).toEqual(['1/0']);
  });
  it('is not impressed by one hitch after another while the screen is quick in between', () => {
    const g = new Governor(phone);
    for (let i = 0; i < 60; i++) {
      expect(g.judge(0.15, 0.004, 1 / 30, false)).toBe('fine');
      expect(g.tooSoon(HZ60)).toBe(true);
    }
  });
  it.each([30, 36, 40, 42, 48, 50, 60, 71, 75, 90, 120, 144])(
    'does not take its own rest for slowness on a screen that refreshes %i times a second',
    (hz) => {
      const g = new Governor({ sharp: 0, effort: 0 });
      expect(idle(g, hz, 60)).toEqual(['0/0']);
    },
  );
  it('helps a phone that stopped saving its battery and then has too much to do', () => {
    const g = new Governor(phone);
    idle(g, 30, 5);
    expect(g.beat).toBeCloseTo(1 / 30);
    idle(g, 60, 5);
    expect(g.beat).toBeCloseTo(HZ60);
    play(g, { gpu: () => 0.04 }, 20);
    expect(g.sharp).toBe(3);
  });
  it('notices a quicker screen during play too, and listens at the next quiet moment', () => {
    const g = new Governor(phone);
    idle(g, 30, 5);
    for (let i = 0; i < 30; i++) g.judge(HZ60, 0.004, HZ60, true);
    expect(g.curious).toBe(true);
    idle(g, 60, 1);
    expect(g.beat).toBeCloseTo(HZ60);
  });
  it('tries a better picture again after a long smooth spell, but only once', () => {
    const g = new Governor(phone);
    play(g, { gpu: () => 0.03 }, 5);
    expect(g.sharp).toBe(2);
    play(g, {}, 60);
    expect(g.sharp).toBe(1);
    const r = play(g, { gpu: (l) => (l.sharp < 2 ? 0.03 : 0.01) }, 120);
    expect(r.levels).toEqual(['1/0', '2/0']); // no to and fro
  });
  it('does not go to and fro on a phone that gets hot and cools down again', () => {
    const g = new Governor(phone),
      seen: string[] = [];
    for (let i = 0; i < 12; i++) {
      seen.push(...play(g, { gpu: () => 0.03 }, 4).levels.slice(1));
      seen.push(...play(g, {}, 40).levels.slice(1));
    }
    expect(seen.length).toBeLessThan(8);
  });
  it('asks for fewer pieces when it crawls and nothing else would help', () => {
    const busy = new Governor(phone),
      weak = new Governor(phone);
    expect(play(busy, { cpu: () => 0.12, idle: 1 }, 6).said).toEqual(['changed', 'tidy']);
    expect(`${busy.sharp}/${busy.effort}`).toBe('1/2');
    expect(play(weak, { gpu: () => 0.12 }, 6).said).toEqual(['changed', 'tidy']);
    expect(`${weak.sharp}/${weak.effort}`).toBe('3/2');
  });
  it('tries the plainest picture once before the kitchen gives up', () => {
    const g = new Governor(phone);
    play(g, { cpu: () => 0.12, idle: 1 }, 6);
    expect(g.plainest()).toBe('changed');
    expect(g.plainest()).toBe('fine');
  });
});
describe('making room', () => {
  it('brushes away the smallest crumbs first, leaves every food there, and says when nothing is left to do', () => {
    const k = make(3);
    k.forceCatch = false;
    for (let i = 0; i < 60; i++) {
      const list = k.piecesOf(cuttable[i % cuttable.length]!.id).sort((a, b) => b.radius - a.radius);
      k.press({ on: 'food', piece: list[i % Math.min(5, list.length)]!, at: list[0]!.p });
      run(k, 0.4);
    }
    run(k, 1);
    const all = k.pieces.size,
      biggest = cuttable.map((f) => Math.max(...k.piecesOf(f.id).map((p) => p.radius)));
    expect(all).toBeGreaterThan(80);
    let rounds = 0;
    while (k.tidy()) rounds++;
    expect(rounds).toBeGreaterThan(0);
    expect(rounds).toBeLessThan(5);
    expect(k.pieces.size).toBeLessThan(50);
    cuttable.forEach((f, i) => {
      expect(Math.max(...k.piecesOf(f.id).map((p) => p.radius)), f.id).toBe(biggest[i]);
    });
    run(k, 1); // and the rest goes on as if nothing happened
    expect(k.rescues).toBe(0);
  });
  /** How many pieces of tomato there are after cutting it again and again. */
  const slices = (k: ReturnType<typeof make>): number => {
    k.forceCatch = false;
    for (let i = 0; i < 40; i++) {
      const list = k.piecesOf('tomato').sort((a, b) => b.radius - a.radius),
        piece = list[i % Math.min(5, list.length)]!;
      k.press({ on: 'food', piece, at: piece.p });
      run(k, 0.4);
    }
    return k.piecesOf('tomato').length;
  };
  it('allows no fewer pieces from then on if there was nothing to brush away', () => {
    const k = make(3);
    expect(k.tidy()).toBe(false);
    expect(slices(k)).toBeGreaterThan(30);
  });
  it('allows as many pieces as at first again once there is fresh food', () => {
    const k = make(3);
    slices(k);
    while (k.tidy());
    expect(k.piecesOf('tomato').length).toBeLessThan(10);
    k.reset();
    expect(slices(k)).toBeGreaterThan(30);
  });
});
