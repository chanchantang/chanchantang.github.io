import type { Vec3 } from './math';

/** One unit is 100 px of the 1600 x 1000 mockup. The board's top is height 0 and its centre is the origin. */
export const STEP = 1 / 120;
export const MAX_STEPS = 5;
export const GRAVITY = 120;
export const COUNTER_Z = -0.67;

export const CAMERA_Z = 34;
/** Direction toward the sun, the same as in the art files. */
export const SUN: Vec3 = (() => {
  const az = (138 * Math.PI) / 180,
    el = (47 * Math.PI) / 180;
  return [Math.cos(az) * Math.cos(el), Math.sin(az) * Math.cos(el), Math.sin(el)];
})();

export type LayoutId = 'desktop' | 'portrait';
export const BOARD: Record<LayoutId, [number, number]> = { desktop: [13.2, 8.2], portrait: [7.6, 12.6] };
/** What must always be visible, and the area the backdrop pictures cover. */
export const FRAME: Record<LayoutId, { need: [number, number]; plate: [number, number] }> = {
  desktop: { need: [15.8, 9.8], plate: [24, 19] },
  portrait: { need: [8.2, 17], plate: [15, 20] },
};
/** The name stitched into the towel in the backdrop pictures: left, foot, right and top. Placed by art/export.py. */
export const NAME: Record<LayoutId, [number, number, number, number]> = {
  desktop: [-7.57, 4.29, -5.5, 4.82],
  portrait: [-3.77, 6.92, -0.05, 7.88],
};
/** Narrower than this width-to-height ratio, the portrait layout takes over. */
export const PORTRAIT_BELOW = 0.85;

export const CUT = {
  /** click to contact, in seconds */
  contact: 0.14,
  lift: 0.065,
  /** fastest the knife can repeat */
  quick: 0.16,
  recover: 0.2,
  /** first cut to window */
  openAfter: 0.85,
  /** thinnest slice that can be taken off an end */
  margin: 0.03,
  /** smallest piece that can still be cut in two */
  smallest: 0.075,
};
export const FISH_CATCH = 0.05;
/** Things on the counter, for drawing them and for the fish to land on. `half` is their half size on the counter and `tall` their height, before scaling. */
export type PropName = 'radio' | 'bowl' | 'cards' | 'dish';
export interface PropPlace {
  x: number;
  y: number;
  rot: number;
  scale: number;
}
export const PROPS: Record<LayoutId, Partial<Record<PropName, PropPlace>>> = {
  desktop: {
    radio: { x: -7.25, y: 1.45, rot: 3, scale: 0.68 },
    bowl: { x: 7.27, y: 3.1, rot: 0, scale: 0.5 },
    cards: { x: 7.27, y: -1.3, rot: -5, scale: 0.62 },
    dish: { x: 7.27, y: 0.85, rot: 0, scale: 0.72 },
  },
  portrait: {
    bowl: { x: 2.95, y: 7.75, rot: 0, scale: 0.68 },
    radio: { x: -2.35, y: -7.12, rot: 88, scale: 0.78 },
  },
};
export const PROP_SIZE: Record<PropName, { half: [number, number]; tall: number }> = {
  radio: { half: [0.86, 1.31], tall: 0.66 },
  bowl: { half: [1.34, 1.34], tall: 1.05 },
  cards: { half: [0.9, 1.2], tall: 0.1 },
  dish: { half: [0.8, 0.8], tall: 0.3 },
};
/** How far the things beside the board move outward, so they stand in the middle of the counter that shows. `half` is how much counter can be seen to each side. */
export function spreadOf(layout: LayoutId, half: number): number {
  const edge = BOARD.desktop[0] / 2;
  return layout === 'portrait' ? 0 : Math.max(0, edge + Math.min(half - edge, 3.6) * 0.5 - 7.25);
}
/** Props that only react to a real shake, not to a single calm cut. */
export const SHAKE_ONLY = 0.12;
