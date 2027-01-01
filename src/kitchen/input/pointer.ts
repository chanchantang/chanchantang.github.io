/** What the hand is doing, in one shape for mouse, pen and touch. */
export interface HandEvents {
  move(x: number, y: number): void;
  leave(): void;
  /** `time` is when it really happened, which on a busy computer is earlier than now */
  press(x: number, y: number, time: number): void;
  /** mouse: the button is let go again */
  lift(time: number): void;
  /** touch: a quick tap */
  tap(x: number, y: number): void;
  /** touch: held down and sliding; the knife shows above the finger */
  aim(x: number, y: number): void;
  release(x: number, y: number): void;
  cancel(): void;
}
const HOLD_MS = 190,
  SLOP = 12;
/** Fingers cover what they touch, so aiming happens this far above them. */
export const FINGER_OFFSET = 84;

export function listen(el: HTMLElement, on: HandEvents): () => void {
  const stop = new AbortController(),
    o = { signal: stop.signal };
  let touch: { id: number; x: number; y: number; timer: number; aiming: boolean } | null = null;
  const drop = (): void => {
    if (touch) {
      clearTimeout(touch.timer);
      if (touch.aiming) on.cancel();
      touch = null;
    }
  };
  el.addEventListener(
    'pointerdown',
    (e) => {
      if (e.pointerType === 'touch') {
        if (touch) {
          drop();
          return;
        }
        const t = { id: e.pointerId, x: e.clientX, y: e.clientY, aiming: false, timer: 0 };
        touch = t;
        t.timer = window.setTimeout(() => {
          if (touch === t) {
            t.aiming = true;
            on.aim(t.x, t.y - FINGER_OFFSET);
          }
        }, HOLD_MS);
      } else if (e.button === 0) {
        el.setPointerCapture(e.pointerId);
        on.move(e.clientX, e.clientY);
        on.press(e.clientX, e.clientY, e.timeStamp);
      }
    },
    o,
  );
  el.addEventListener(
    'pointermove',
    (e) => {
      if (e.pointerType !== 'touch') {
        // with another button already down, a press is reported here
        on.move(e.clientX, e.clientY);
        if (e.button === 0) {
          if (e.buttons & 1) on.press(e.clientX, e.clientY, e.timeStamp);
          else on.lift(e.timeStamp);
        }
        return;
      }
      if (!touch || touch.id !== e.pointerId) return;
      if (touch.aiming) {
        touch.x = e.clientX;
        touch.y = e.clientY;
        on.aim(e.clientX, e.clientY - FINGER_OFFSET);
      } else if (Math.hypot(e.clientX - touch.x, e.clientY - touch.y) > SLOP) drop();
    },
    o,
  );
  el.addEventListener(
    'pointerup',
    (e) => {
      if (e.pointerType !== 'touch') {
        if (e.button === 0) on.lift(e.timeStamp);
        return;
      }
      if (e.pointerType !== 'touch' || !touch || touch.id !== e.pointerId) return;
      const t = touch;
      touch = null;
      clearTimeout(t.timer);
      if (t.aiming) on.release(e.clientX, e.clientY - FINGER_OFFSET);
      else on.tap(e.clientX, e.clientY);
    },
    o,
  );
  el.addEventListener(
    'pointercancel',
    (e) => {
      if (e.pointerType !== 'touch') on.lift(e.timeStamp);
      else if (touch && touch.id === e.pointerId) drop();
    },
    o,
  );
  el.addEventListener(
    'pointerleave',
    (e) => {
      if (e.pointerType !== 'touch') on.leave();
    },
    o,
  );
  el.addEventListener(
    'contextmenu',
    (e) => {
      e.preventDefault();
    },
    o,
  );
  return () => {
    drop();
    stop.abort();
  };
}
