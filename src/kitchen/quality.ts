/**
 * Keeps the kitchen smooth on whatever it runs on. All settings that trade beauty for speed are here, and nowhere else.
 * Physics, input and what can be done in the kitchen are the same at every level.
 *
 * A frame can be late for two reasons that need different cures. When the graphics card has too many pixels to fill, a less sharp
 * picture helps. When the processor has too much to prepare, that changes nothing, and only preparing less often helps.
 */

/** From best to plainest. `pixels` is the most screen pixels per page pixel, and `finer` draws half as many again, for smoother edges on ordinary screens. */
export const SHARP = [
  { pixels: 2, finer: true, shadow: 2048, ripple: true },
  { pixels: 1.5, finer: false, shadow: 2048, ripple: true },
  { pixels: 1.1, finer: false, shadow: 1024, ripple: true },
  { pixels: 0.8, finer: false, shadow: 1024, ripple: false },
] as const;
/** While things move: every how many frames the sun's shadows and the soft dark line under things are drawn again. */
export const EFFORT = [
  { sun: 1, contact: 1 },
  { sun: 1, contact: 2 },
  { sun: 2, contact: 3 },
] as const;

/** Drawings a second while nothing moves but the breathing fish. That is smooth enough for a breath of two seconds, and saves a phone's battery. */
const REST = 30,
  /** the shortest wait between two of them, in seconds: a little less, because no screen keeps time exactly */
  SOON = 1 / REST - 0.005;

/** What the browser tells about a device. Not every browser tells everything. */
export interface Device {
  /** the main pointer is a finger */ touch: boolean;
  /** in GB */ memory?: number | undefined;
  cores?: number | undefined;
  /** the widest picture the graphics card can hold */ widest: number;
}
export interface Level {
  sharp: number;
  effort: number;
}
/** A first guess. What the frames turn out to take corrects it. */
export function levelFor({ touch, memory = 8, cores = 8, widest }: Device): Level {
  const poor = memory <= 2 || widest < 8192,
    modest = poor || (memory <= 4 && cores <= 4);
  return { sharp: poor ? 2 : touch ? 1 : 0, effort: modest ? 1 : 0 };
}

/** What to do after a frame. `tidy`: it crawls although everything that could help was done, and only fewer pieces are left to try. */
export type Verdict = 'fine' | 'changed' | 'tidy';
/** Seconds. A frame this late is a standstill, not a slow frame. */
const CRAWL = 0.09,
  /** how much later than wanted frames may come before something is done: below 43 a second on an ordinary screen */
  LATE = 1.41,
  SMOOTH = 1.12,
  /** the processor alone nearly fills a frame */
  BUSY = 0.75,
  /** how long frames are watched before each decision */
  WATCH = 2,
  /** frames after a change or at the start that are not counted: they carry the cost of the change */
  GRACE = 40,
  /** so many smooth spells of play, and one step down is taken back */
  CALMER = 5,
  /** so many refreshes that came quicker than the screen was heard to refresh, and it is worth listening again */
  QUICKER = 10;

/** Watches how long frames take and sets the level. It knows nothing of screens or graphics, so the tests can play any device to it. */
export class Governor {
  sharp: number;
  effort: number;
  /** seconds between two refreshes of the screen, once known */
  beat = 0;
  private skip = GRACE;
  private sum = { time: 0, gaps: 0, wanted: 0, work: 0, active: 0 };
  private crawling = 0;
  private toiling = 0;
  private smooth = 0;
  /** it went up again once. If it then has to go down, it stays there, or the picture would go to and fro. */
  private climbed = false;
  private settled = false;
  private heard: number[] | null = [];
  private quicker = 0;
  constructor(private start: Level) {
    this.sharp = start.sharp;
    this.effort = start.effort;
  }

  /**
   * `gap` is the time since the last drawn frame and `work` what the kitchen's own code took of it, in seconds.
   * `wanted` is the gap that was asked for: longer while nothing but the fish moves.
   */
  judge(gap: number, work: number, wanted: number, active: boolean): Verdict {
    this.time(gap);
    const slow = gap > CRAWL;
    this.crawling = slow ? this.crawling + Math.min(gap, 0.5) : 0;
    this.toiling = slow ? this.toiling + Math.min(work, 0.5) : 0;
    if (this.crawling >= 2) {
      const busy = this.toiling > this.crawling / 2;
      this.crawling = this.toiling = 0;
      this.settled = this.climbed;
      return this.set(busy ? this.sharp : SHARP.length - 1, EFFORT.length - 1) === 'changed' ? 'changed' : 'tidy';
    }
    if (this.skip > 0) {
      this.skip--;
      return 'fine';
    }
    if (gap > CRAWL) return 'fine';
    const s = this.sum;
    s.time += gap;
    s.gaps += gap;
    s.wanted += Math.max(wanted, this.beat);
    s.work += work;
    if (active) s.active += gap;
    if (s.time < WATCH) return 'fine';
    const late = s.gaps / s.wanted,
      // not of the time it took: a frame that just misses a refresh waits for the next one, and then half of that time is idle
      busy = s.work / s.wanted,
      played = s.active > WATCH / 2;
    this.sum = { time: 0, gaps: 0, wanted: 0, work: 0, active: 0 };
    if (late > LATE) {
      this.smooth = 0;
      this.settled = this.climbed;
      // perhaps the screen is the slow one, such as a phone's that saves its battery: listen again when it is quiet
      if (!this.heard) this.heard = [];
      return this.lower(busy);
    }
    if (late < SMOOTH && played && ++this.smooth >= CALMER && !this.settled) return this.raise();
    return 'fine';
  }
  private lower(busy: number): Verdict {
    // a less sharp picture is no less work for the processor: it would be ugly for nothing
    if (busy <= BUSY && this.sharp < SHARP.length - 1) return this.set(this.sharp + 1, this.effort);
    return this.set(this.sharp, Math.min(this.effort + 1, EFFORT.length - 1));
  }
  private raise(): Verdict {
    this.smooth = 0;
    const v = this.set(Math.max(this.sharp - 1, this.start.sharp), Math.max(this.effort - 1, this.start.effort));
    this.climbed ||= v === 'changed';
    return v;
  }
  /** The gap to expect between two drawings at rest. A drawing has to wait for the screen, so it is a whole number of refreshes. */
  get rest(): number {
    return this.beat ? Math.ceil(SOON / this.beat + 0.05) * this.beat : 1 / REST;
  }
  /** At rest: whether the screen refreshed too soon after the last drawing for another one. */
  tooSoon(gap: number): boolean {
    if (gap >= SOON) return false;
    this.crawling = this.toiling = 0; // whatever made the last drawing late is not for lasting
    this.time(gap);
    return true;
  }
  /** A phone stops saving its battery, or the window moves to another screen. Left alone, real slowness would pass for that of the old screen. */
  private time(gap: number): void {
    if (this.heard || this.beat < 0.02 || gap > this.beat * 0.75) return;
    if (++this.quicker >= QUICKER) this.heard = [];
  }
  /** There is new food on the board. What the many pieces had cost is over, but the graphics card is the same as before. */
  fresh(): Verdict {
    this.smooth = this.crawling = this.toiling = 0;
    this.skip = GRACE;
    this.sum = { time: 0, gaps: 0, wanted: 0, work: 0, active: 0 };
    return this.set(this.sharp, this.start.effort);
  }
  /** The last thing to try before giving up. */
  plainest(): Verdict {
    return this.set(SHARP.length - 1, EFFORT.length - 1);
  }
  private set(sharp: number, effort: number): Verdict {
    if (sharp === this.sharp && effort === this.effort) return 'fine';
    this.sharp = sharp;
    this.effort = effort;
    this.skip = GRACE;
    this.sum = { time: 0, gaps: 0, wanted: 0, work: 0, active: 0 };
    return 'changed';
  }

  /** Whether it would like a moment without any drawing, to hear how often the screen refreshes by itself. */
  get curious(): boolean {
    return !!this.heard;
  }
  /** One refresh of the screen during which nothing was drawn. `work` is what the kitchen still did in it. */
  hear(gap: number, work: number): Verdict {
    const list = this.heard;
    if (!list) return 'fine';
    list.push(work < gap * 0.4 ? gap : 0); // otherwise the kitchen itself may be what the screen waited for
    if (list.length < 9) return 'fine';
    this.heard = null;
    this.quicker = 0;
    // the first ones may still wait for the last drawing
    const was = this.beat,
      beat = list.slice(2).sort((a, b) => a - b)[3]!;
    if (!beat) return 'fine';
    this.beat = beat;
    // the frames were as quick as the screen allows, so the steps down were for nothing
    if (this.beat > 0.024 && this.beat > was * 1.3) return this.set(this.start.sharp, this.start.effort);
    return 'fine';
  }
}
