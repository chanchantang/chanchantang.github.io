import type { FoodId, KitchenApp, PropAction } from '../kitchen';
import { settings } from './settings';
import { markSkills } from './skills';
import { ProjectTabs, Windows } from './windows';

const $ = <T extends Element>(q: string): T => document.querySelector<T>(q)!;
const canvas = $<HTMLCanvasElement>('.kitchen canvas'),
  status = $<HTMLElement>('[data-say]'),
  hands = $<HTMLElement>('.by-hand'),
  loading = $<HTMLElement>('.loading'),
  query = new URLSearchParams(location.search),
  /** a visit for looking inside: no arrival, and the kitchen runs however slow it is */
  inspect = query.has('inspect');
let kitchen: KitchenApp | null = null,
  muted = settings.muted;

// ---------------------------------------------------------------- words for screen readers, never more than one a second
let sayTimer = 0,
  sayNext = '';
const say = (text: string): void => {
  sayNext = text;
  if (sayTimer) return;
  status.textContent = text;
  sayNext = '';
  sayTimer = window.setTimeout(() => {
    sayTimer = 0;
    if (sayNext) say(sayNext);
  }, 1000);
};

// ---------------------------------------------------------------- windows
const projects = document.querySelector('[data-projects]');
const windows = new Windows(
  {
    opened: () => {
      document.body.classList.add('covered');
      kitchen?.pause();
    },
    closed: () => {
      document.body.classList.remove('covered');
      void start();
      kitchen?.resume();
    },
  },
  projects && new ProjectTabs(projects),
);
const skills = document.querySelector('[data-skills]');
if (skills) markSkills(skills);
// the bar at the top opens the same windows; without scripts the menu's links lead to the same trays, laid out as an ordinary page
for (const a of document.querySelectorAll<HTMLAnchorElement>('.bar [data-section]'))
  a.addEventListener('click', (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    kitchen?.cancelOpen();
    windows.open(a.dataset.section!);
  });

// ---------------------------------------------------------------- props that do a job
const soundButton = $<HTMLButtonElement>('[data-prop=sound]');
function setMuted(m: boolean): void {
  muted = m;
  settings.muted = m;
  kitchen?.setMuted(m);
  soundButton.setAttribute('aria-pressed', String(!m));
  say(m ? 'Sound off' : 'Sound on');
}
function prop(what: PropAction): void {
  if (what === 'sound') setMuted(!muted);
  if (what === 'fresh') {
    kitchen?.reset();
    say('Fresh food on the board');
  }
}
soundButton.setAttribute('aria-pressed', String(!muted));

// ---------------------------------------------------------------- working without a mouse
for (const b of hands.querySelectorAll<HTMLButtonElement>('[data-food]')) {
  const id = b.dataset.food as FoodId;
  b.addEventListener('focus', () => {
    if (b.matches(':focus-visible')) kitchen?.aim(id);
  });
  b.addEventListener('blur', () => {
    kitchen?.aim(null);
  });
  b.addEventListener('click', () => {
    kitchen?.cut(id);
  });
}
for (const b of hands.querySelectorAll<HTMLButtonElement>('[data-prop]'))
  b.addEventListener('click', () => {
    kitchen?.audio.unlock();
    prop(b.dataset.prop as PropAction);
  });
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !windows.current) kitchen?.cancelOpen();
});

// ---------------------------------------------------------------- the kitchen itself
/** Loads the pictures on the closed trays. Called once the kitchen no longer needs the connection, so that no tray opens half empty. */
function decorate(): void {
  for (const i of document.querySelectorAll<HTMLImageElement>('.tray .garnish')) i.loading = 'eager';
}
/** Asks for graphics once and hands them straight back: a phone has little room for a second set. */
function hasGraphics(): boolean {
  // without a graphics card the processor would have to draw, and the whole page would crawl
  const gl = document.createElement('canvas').getContext('webgl2', { failIfMajorPerformanceCaveat: !inspect });
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
  return !!gl;
}
function failed(reason: string): void {
  console.warn(`Kitchen unavailable: ${reason}`);
  kitchen = null;
  document.body.dataset.kitchen = 'failed';
  decorate();
  hands.hidden = true;
  $<HTMLElement>('.menu-note').hidden = false;
  for (const a of document.querySelectorAll<HTMLAnchorElement>('.menu [data-section]'))
    a.href = `#${a.dataset.section!}`;
}
let started = false;
async function start(): Promise<void> {
  if (started) return;
  started = true;
  delete document.body.dataset.kitchen;
  if (query.has('no-kitchen') || typeof WebAssembly === 'undefined' || !hasGraphics()) {
    failed('WebGL 2, a graphics card or WebAssembly is missing');
    return;
  }
  try {
    const { KitchenApp, profileOf } = await import('../kitchen'),
      seed = Number(query.get('seed'));
    const app = new KitchenApp(
      canvas,
      {
        progress: (share) => {
          loading.style.setProperty('--done', share.toFixed(3));
        },
        ready: () => {
          kitchen = app;
          document.body.dataset.kitchen = 'ready';
          // the kitchen has faded in over it by then
          setTimeout(() => {
            loading.hidden = true;
          }, 500);
          decorate();
          settings.visit();
          if (windows.current) app.pause();
          if (inspect) (window as unknown as { kitchen: KitchenApp }).kitchen = app;
          if (query.has('perf'))
            void import('./readout').then((r) => {
              r.showReadout(app);
            });
        },
        open: (section, food) => {
          const x = app.simulation.middleOf(food)?.[0] ?? 0;
          windows.open(section, Math.abs(x) < 1 ? 0 : Math.sign(x));
        },
        cut: (food, landed) => {
          if (landed) settings.cuts = app.cuts;
          say(
            landed
              ? `${profileOf(food).name} cut. ${app.cuts} ${app.cuts === 1 ? 'cut' : 'cuts'} so far`
              : 'The fish dodged',
          );
        },
        broke: () => {
          say('The cutting board broke in two. Start fresh brings a new one.');
        },
        prop,
        failed,
      },
      {
        base: import.meta.env.BASE_URL,
        muted,
        reducedMotion: settings.calm,
        cuts: settings.cuts,
        skipArrival: settings.visited || inspect,
        patient: inspect,
        ...(seed ? { seed } : {}),
      },
    );
    settings.onSystemChange(() => {
      kitchen?.setReducedMotion(settings.calm);
    });
    await app.start();
  } catch (e) {
    failed(e instanceof Error ? e.message : String(e));
  }
}
windows.follow();
// Someone who came for a section reads it first; the kitchen loads when its tray closes.
if (windows.current) document.body.dataset.kitchen = 'waiting';
// let the name and backdrop appear before the heavy part starts loading
else
  requestAnimationFrame(() =>
    setTimeout(() => {
      void start();
    }, 0),
  );
window.addEventListener('pageshow', (e) => {
  if (e.persisted) {
    kitchen?.setReducedMotion(settings.calm);
    if (!windows.current) kitchen?.resume();
  }
});
