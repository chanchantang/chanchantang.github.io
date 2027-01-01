import { Random } from '../random';
import { RATE, SOUNDS, finish, type SoundName } from './synth';

const VARIANTS = 6,
  /** how many sounds may be heard at the same moment */
  VOICES = 10,
  MASTER = 1.5;
interface Voice {
  node: AudioBufferSourceNode;
  gain: GainNode;
  loud: number;
  from: number;
  until: number;
}
export interface PlayOptions {
  gain?: number;
  at?: number;
  pan?: number;
  pitch?: number;
}

/** Plays kitchen sounds. Silent until the first press, because browsers require one. */
export class KitchenAudio {
  private context: AudioContext | null = null;
  private out: GainNode | null = null;
  private bank = new Map<SoundName, AudioBuffer[]>();
  private waves = new Map<SoundName, Float32Array[]>();
  private last = new Map<SoundName, number>();
  private quietUntil = new Map<string, number>();
  private voices: Voice[] = [];
  private sleep: ReturnType<typeof setTimeout> | undefined;
  private rng = new Random(913);
  /** every sound asked for, for tests */
  played = 0;
  muted: boolean;
  constructor(muted: boolean) {
    this.muted = muted;
  }

  /** Call inside a click, tap or key press. */
  unlock(): void {
    try {
      if (!this.context) {
        this.context = new AudioContext({ latencyHint: 'interactive' });
        const limit = this.context.createDynamicsCompressor();
        limit.threshold.value = -9;
        limit.knee.value = 8;
        limit.ratio.value = 5;
        limit.attack.value = 0.005;
        limit.release.value = 0.1; // gentle, so the snap of a cut survives
        this.out = this.context.createGain();
        this.out.gain.value = this.muted ? 0 : MASTER;
        this.out.connect(limit).connect(this.context.destination);
      }
      this.resume();
    } catch {
      this.context = null;
    }
  }
  /** Makes the sounds a little at a time while the page is idle, so the first cut never waits for them. */
  prepare(): void {
    const jobs = Array.from({ length: VARIANTS }, () => Object.keys(SOUNDS) as SoundName[]).flat(),
      next = (): void => {
        const end = performance.now() + 4;
        while (jobs.length && performance.now() < end) this.make(jobs.shift()!);
        if (jobs.length) setTimeout(next, 20);
      };
    setTimeout(next, 60);
  }
  private make(name: SoundName): void {
    const l = this.waves.get(name) ?? [];
    if (l.length < VARIANTS) l.push(finish(SOUNDS[name](this.rng)));
    this.waves.set(name, l);
  }
  /** The ready-made variations of one sound, making a first one on the spot if there is none yet. */
  private ready(name: SoundName): AudioBuffer[] {
    if (!(name in SOUNDS)) return [];
    if (!this.waves.has(name)) this.make(name);
    const from = this.waves.get(name)!,
      to = this.bank.get(name) ?? [];
    while (to.length < from.length) {
      const d = from[to.length]!,
        b = this.context!.createBuffer(1, d.length, RATE);
      b.copyToChannel(d as Float32Array<ArrayBuffer>, 0);
      to.push(b);
    }
    this.bank.set(name, to);
    return to;
  }
  get now(): number {
    return this.context?.currentTime ?? 0;
  }
  /**
   * Seconds between handing over a sound and hearing it, less the one frame that the picture takes too. Sounds asked for ahead of time start this much sooner,
   * so a knock is heard as the blade is seen to land. Never more than the shortest notice they are given.
   */
  private get lag(): number {
    const { outputLatency = 0, baseLatency = 0 } = this.context as Partial<AudioContext>;
    return Math.max(0, Math.min(0.045, (outputLatency || baseLatency) + 0.006 - 0.016)); // 6 ms of it is the limiter looking ahead
  }
  setMuted(m: boolean): void {
    this.muted = m;
    if (this.context && this.out) this.out.gain.setTargetAtTime(m ? 0 : MASTER, this.context.currentTime, 0.015);
  }

  /** `at` is a delay in seconds from now. */
  play(name: SoundName, { gain = 1, at = 0, pan = 0, pitch = 1 }: PlayOptions = {}): void {
    const c = this.context;
    if (!c || !this.out || gain < 0.015) return;
    const list = this.ready(name);
    if (!list.length) return;
    this.played++;
    if (this.muted || (c.state !== 'running' && c.state !== 'suspended')) return;
    const t = c.currentTime + Math.max(0, at - this.lag);
    this.voices = this.voices.filter((v) => v.until > c.currentTime);
    // only what is heard at that moment counts: the strokes of a run are all asked for at once, but follow one another
    const heard = this.voices.filter((v) => v.from <= t && v.until > t);
    if (heard.length >= VOICES) {
      const left = (v: Voice): number => v.loud * Math.exp((v.from - t) / 0.05),
        weakest = heard.reduce((a, b) => (left(b) < left(a) ? b : a));
      if (left(weakest) > gain) return;
      this.release(weakest, t);
    }
    let i = this.rng.int(list.length);
    if (i === this.last.get(name)) i = (i + 1) % list.length;
    this.last.set(name, i);
    const node = c.createBufferSource(),
      g = c.createGain(),
      p = c.createStereoPanner();
    node.buffer = list[i]!;
    node.playbackRate.value = pitch * this.rng.range(0.96, 1.04);
    g.gain.value = gain * this.rng.range(0.88, 1.05);
    p.pan.value = Math.max(-0.5, Math.min(0.5, pan));
    node.connect(g).connect(p).connect(this.out);
    node.start(t);
    node.onended = () => {
      g.disconnect();
      p.disconnect();
    };
    this.voices.push({ node, gain: g, loud: gain, from: t, until: t + list[i]!.duration / node.playbackRate.value });
  }
  /** Lets a sound die away quickly from this moment on, without a click. */
  private release(v: Voice, t: number): void {
    v.gain.gain.setTargetAtTime(0, t, 0.01);
    v.node.stop(t + 0.06);
    v.until = t;
  }
  /** Same as `play`, but at most once per `gap` seconds for each `key`. */
  sparse(key: string, gap: number, name: SoundName, o: PlayOptions): void {
    const n = this.now;
    if ((this.quietUntil.get(key) ?? 0) > n) return;
    this.quietUntil.set(key, n + gap);
    this.play(name, o);
  }
  get voiceCount(): number {
    const t = this.now;
    return this.voices.filter((v) => v.from <= t && v.until > t).length;
  }
  /** The tab is hidden: everything fades first, so nothing is cut off now or finishes when the visitor comes back. */
  suspend(): void {
    const c = this.context;
    if (!c) return;
    for (const v of this.voices) if (v.until > c.currentTime) this.release(v, c.currentTime);
    clearTimeout(this.sleep);
    this.sleep = setTimeout(() => void c.suspend().catch(() => undefined), 80);
  }
  resume(): void {
    clearTimeout(this.sleep);
    // not only "suspended": after a phone call an iPhone says "interrupted"
    if (this.context && this.context.state !== 'running') void this.context.resume().catch(() => undefined);
  }
}
