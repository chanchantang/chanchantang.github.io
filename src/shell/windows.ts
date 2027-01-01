import { settings } from './settings';

export interface WindowHooks {
  opened(id: string): void;
  closed(id: string): void;
}
const all = [...document.querySelectorAll<HTMLDialogElement>('dialog[data-window]')],
  byId = new Map(all.map((d) => [d.dataset.window!, d]));
const OPEN = 380,
  CLOSE = 240,
  PAUSE = 450;

/** What the address asks for after #: a section and perhaps one project in it, as in #projects/name. A damaged address asks for nothing. */
function wantedByAddress(): [id: string, project: string] {
  try {
    const [id = '', project = ''] = decodeURIComponent(location.hash.slice(1)).split('/');
    return [id, project];
  } catch {
    return ['', ''];
  }
}

/** Opens and closes the trays, and keeps the address bar and the Back button in step with them. */
export class Windows {
  current: string | null = null;
  private pushed = false;
  private closing: Animation | null = null;
  /** Quick chopping often runs on past the moment a tray opens. Those clicks are not meant for the tray, so none count until the hand has paused. */
  private chopping = false;
  private lastPress = 0;
  private pressAt: [number, number] = [-99, -99];
  constructor(
    private hooks: WindowHooks,
    private projects: ProjectTabs | null,
  ) {
    // a pause, or a move to another place, means the click is meant for the window
    window.addEventListener(
      'pointerdown',
      (e) => {
        const now = performance.now(),
          [x, y] = this.pressAt;
        if (now - this.lastPress > PAUSE || Math.hypot(e.clientX - x, e.clientY - y) > 24) this.chopping = false;
        this.lastPress = now;
        this.pressAt = [e.clientX, e.clientY];
      },
      true,
    );
    window.addEventListener(
      'click',
      (e) => {
        if (this.chopping && this.current && e.detail > 0) {
          e.preventDefault();
          e.stopImmediatePropagation();
        }
      },
      true,
    );
    for (const d of all) {
      d.addEventListener('cancel', (e) => {
        e.preventDefault();
        this.close();
      });
      d.addEventListener('click', (e) => {
        const t = e.target as HTMLElement;
        if (t.closest('[data-close]') || (t === d && this.outside(d, e))) this.close();
      });
    }
    window.addEventListener('popstate', () => {
      this.pushed = false;
      this.follow();
    });
    window.addEventListener('hashchange', () => {
      this.follow();
    });
  }
  private outside(d: HTMLElement, e: MouseEvent): boolean {
    const b = d.getBoundingClientRect();
    return e.detail > 0 && (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom);
  }
  /** Matches the open window to the address, for links, reloads and Back. */
  follow(): void {
    const [id, project] = wantedByAddress();
    if (byId.has(id) && id !== 'easter-egg') {
      if (id === 'projects') this.projects?.choose(project);
      if (this.current !== id) this.show(id);
    } else if (this.current) this.hide();
  }
  /** `side` is where the ingredient lies: -1 left, 1 right. The tray comes from there. */
  open(id: string, side = 0): void {
    if (!byId.has(id) || this.current === id) return;
    if (id !== 'easter-egg') {
      history.pushState({ window: id }, '', `#${id}${id === 'projects' ? (this.projects?.address ?? '') : ''}`);
      this.pushed = true;
    }
    this.show(id, side);
  }
  close(): void {
    if (!this.current) return;
    if (this.pushed) {
      this.pushed = false;
      history.back();
      return;
    }
    if (location.hash) history.replaceState(null, '', location.pathname + location.search);
    this.hide();
  }
  private side = 0;
  private slide(): string {
    return settings.calm
      ? 'none'
      : `translate(${this.side * 46}vw, ${this.side ? 6 : 40}vh) rotate(${this.side * 3}deg)`;
  }
  private show(id: string, side = 0): void {
    if (this.closing) {
      const a = this.closing;
      this.closing = null;
      a.finish();
    }
    if (this.current) {
      byId.get(this.current)!.close();
      this.hooks.closed(this.current);
    }
    const d = byId.get(id)!;
    this.current = id;
    this.side = side;
    this.chopping = true;
    this.lastPress = performance.now();
    d.showModal();
    // the content scrolls on most screens, the whole tray in very short windows
    for (const part of d.querySelectorAll('.tray-inside, .tray-content')) part.scrollTop = 0;
    // not every browser lets the keyboard reach words that scroll unless they can be focused
    const words = d.querySelector<HTMLElement>('.tray-content')!;
    if (words.scrollHeight > words.clientHeight) words.tabIndex = 0;
    else words.removeAttribute('tabindex');
    d.querySelector<HTMLElement>('h2')!.focus({ preventScroll: true });
    d.classList.remove('leaving');
    d.animate(
      [
        { transform: this.slide(), opacity: 0 },
        { opacity: 1, offset: 0.22 },
        { transform: 'none', opacity: 1 },
      ],
      { duration: settings.calm ? 160 : OPEN, easing: 'cubic-bezier(.16, 1, .3, 1)' },
    );
    this.hooks.opened(id);
  }
  private hide(): void {
    const id = this.current;
    if (!id) return;
    const d = byId.get(id)!;
    this.current = null;
    d.classList.add('leaving');
    const a = d.animate(
      [
        { transform: 'none', opacity: 1 },
        { opacity: 1, offset: 0.55 },
        { transform: this.slide(), opacity: 0 },
      ],
      { duration: settings.calm ? 120 : CLOSE, easing: 'cubic-bezier(.5, 0, .9, .4)', fill: 'forwards' },
    );
    this.closing = a;
    a.onfinish = () => {
      if (this.closing === a) this.closing = null;
      d.close();
      d.classList.remove('leaving');
      a.cancel();
    };
    this.hooks.closed(id);
  }
}

/** Project coins act as tabs: arrow keys move between them, and the address remembers which one is open. */
export class ProjectTabs {
  private tabs: HTMLButtonElement[];
  private chosen = 0;
  constructor(box: Element) {
    this.tabs = [...box.querySelectorAll<HTMLButtonElement>('[role=tab]')];
    this.tabs.forEach((t, i) => {
      t.addEventListener('click', () => {
        this.pick(i);
      });
      t.addEventListener('keydown', (e) => {
        const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
        if (!step) return;
        e.preventDefault();
        this.pick((i + step + this.tabs.length) % this.tabs.length);
        this.tabs[this.chosen]!.focus();
      });
    });
    // the coins stand in a row in the tray's narrow form, which starts at the same width in global.css
    const row = matchMedia('(max-aspect-ratio: 85/100), (max-width: 720px)'),
      turn = (): void => {
        box.querySelector('[role=tablist]')!.setAttribute('aria-orientation', row.matches ? 'horizontal' : 'vertical');
      };
    row.addEventListener('change', turn);
    turn();
  }
  /** What to add to #projects so that a reload or a shared link shows the same project. The first needs nothing. */
  get address(): string {
    return this.chosen ? `/${this.tabs[this.chosen]!.dataset.project!}` : '';
  }
  /** Shows a project by its name in the address, or the first if there is no such project. */
  choose(project: string): void {
    this.show(
      Math.max(
        0,
        this.tabs.findIndex((t) => t.dataset.project === project),
      ),
    );
  }
  /** Chosen by the visitor. The address changes in place, so Back still closes the tray in one step. */
  private pick(i: number): void {
    this.show(i);
    history.replaceState(history.state, '', `#projects${this.address}`);
  }
  private show(i: number): void {
    this.chosen = i;
    this.tabs.forEach((t, j) => {
      t.setAttribute('aria-selected', String(i === j));
      t.tabIndex = i === j ? 0 : -1;
      document.getElementById(t.getAttribute('aria-controls')!)!.hidden = i !== j;
    });
  }
}
