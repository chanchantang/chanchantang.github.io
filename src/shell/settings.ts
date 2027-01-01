/** Choices that are remembered between visits. Storage may be blocked, so every read and write can fail quietly. */
const read = (k: string): string | null => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
const write = (k: string, v: string): void => {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* private mode: keep going without remembering */
  }
};
const system = matchMedia('(prefers-reduced-motion: reduce)');

export const settings = {
  get muted(): boolean {
    return read('muted') === 'yes';
  },
  set muted(v: boolean) {
    write('muted', v ? 'yes' : 'no');
  },
  /** Less motion, as the visitor's device asks. */
  get calm(): boolean {
    return system.matches;
  },
  /** Has the kitchen already been shown in this visit? */
  get visited(): boolean {
    try {
      return sessionStorage.getItem('visited') === 'yes';
    } catch {
      return false;
    }
  },
  visit(): void {
    try {
      sessionStorage.setItem('visited', 'yes');
    } catch {
      /* fine */
    }
  },
  /** Cuts made since this tab was opened. */
  get cuts(): number {
    try {
      return Number(sessionStorage.getItem('cuts')) || 0;
    } catch {
      return 0;
    }
  },
  set cuts(n: number) {
    try {
      sessionStorage.setItem('cuts', String(n));
    } catch {
      /* fine */
    }
  },
  onSystemChange(run: () => void): void {
    system.addEventListener('change', run);
  },
};
