import type { IngredientProfile } from './types';

/** Squeaky skin, soft middle. Slices topple into each other like dominoes. */
export const eggplant: IngredientProfile = {
  id: 'eggplant',
  section: 'projects',
  label: "What I've made",
  name: 'Eggplant',
  models: ['eggplant'],
  place: { desktop: { x: -3.75, y: -1.7, rot: -7, scale: 0.96 }, portrait: { x: -1.3, y: -1.1, rot: -7, scale: 0.86 } },
  tape: { desktop: { x: -3.5, y: -3.12, rot: -7, w: 1.85 }, portrait: { x: -1.85, y: -2.28, rot: -7, w: 2.6 } },
  cut: {
    axis: [1, 0, 0],
    strokes: 6,
    gap: 0.092,
    step: 0.2,
    toward: -1,
    freeze: 0.035,
    through: 0.035,
    dent: 0.05,
    maxPieces: 60,
    joint: null,
  },
  inside: { material: 'eggplantInside', of: ['egg'], map: 'grain', core: [1, 0, 0] },
  body: { density: 0.4, grip: 0.7, bounce: 0.02, spinLoss: 2.6 },
  release: { fan: 8, push: 5, topple: 8, spin: 0.7, lift: 0.4 },
  effects: { kind: 'seeds', amount: 9, colour: '#d3b877' },
  sound: { cut: 'soft', gain: 0.95 },
};
