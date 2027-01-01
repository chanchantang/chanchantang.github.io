import type { IngredientProfile } from './types';

/** Skin dents, then gives. Halves roll open and a slice flops flat. */
export const tomato: IngredientProfile = {
  id: 'tomato',
  section: 'about',
  label: 'Who I am',
  name: 'Tomato',
  models: ['tomato'],
  place: { desktop: { x: 1.25, y: 2.05, rot: 0, scale: 1 }, portrait: { x: -1.9, y: 2.15, rot: 0, scale: 1.02 } },
  tape: { desktop: { x: 1.95, y: 0.52, rot: -3, w: 1.3 }, portrait: { x: -2, y: 0.66, rot: -3, w: 1.85 } },
  cut: {
    axis: null,
    strokes: 2,
    gap: 0.17,
    step: 0.34,
    toward: 0,
    freeze: 0.05,
    through: 0.055,
    dent: 0.13,
    maxPieces: 60,
    joint: null,
  },
  inside: { material: 'tomatoInside', of: ['tom'], map: 'grain', core: [-0.616, 0, 0.788] },
  body: { density: 0.55, grip: 0.75, bounce: 0.02, spinLoss: 3.2, foot: 0.055 },
  release: { fan: 8, push: 6, topple: 5.5, spin: 1.2, lift: 0.5 },
  effects: { kind: 'juice', amount: 16, colour: '#f0502c' },
  sound: { cut: 'wet', gain: 1 },
};
