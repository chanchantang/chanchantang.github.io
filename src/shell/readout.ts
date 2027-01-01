import type { KitchenApp } from '../kitchen';

/** Numbers in a corner, for trying the kitchen on a real phone, where no developer tools are at hand. Only loaded with `?perf` in the address. */
export function showReadout(kitchen: KitchenApp): void {
  const box = document.createElement('pre');
  box.className = 'readout';
  box.setAttribute('aria-hidden', 'true');
  box.style.cssText =
    'position:fixed;left:6px;bottom:6px;z-index:9;margin:0;padding:6px 8px;border-radius:6px;background:#000b;color:#fff;font:11px/1.35 monospace;pointer-events:none';
  document.body.append(box);
  const began = performance.now();
  let from = began,
    drawn = kitchen.report().drawn,
    last = 0,
    worst = 0,
    late = 0;
  const watch = (now: number): void => {
    if (last) {
      worst = Math.max(worst, now - last);
      if (now - last > 50) late++;
    }
    last = now;
    requestAnimationFrame(watch);
    if (now - from < 1000) return;
    const r = kitchen.report(),
      s = (now - from) / 1000,
      minutes = (now - began) / 60_000;
    box.textContent = [
      `${Math.round((r.drawn - drawn) / s)} drawings a second`,
      `${r.work.toFixed(1)} ms of work in the last`,
      `${Math.round(worst)} ms longest wait`,
      `${late} waits over 50 ms in ${minutes.toFixed(1)} min`,
      `${r.calls} draw calls, ${r.pieces} pieces, ${r.awake} moving`,
      `level ${r.quality}/${r.effort}, ${r.buffer}`,
      `screen ${r.beat ? Math.round(1000 / r.beat) : '?'} Hz`,
    ].join('\n');
    from = now;
    drawn = r.drawn;
    worst = 0;
  };
  requestAnimationFrame(watch);
}
