import type { IngredientProfile } from './types';

/** Resists, then drops through with a thud. Blocks barely slide. */
export const cheese: IngredientProfile = {
  id: 'cheese',
  section: 'experience',
  label: "Where I've worked",
  name: 'Cheese',
  models: ['cheese'],
  place: { desktop: { x: 4.75, y: 1.75, rot: 84, scale: 0.96 }, portrait: { x: 1.85, y: 2.1, rot: 80, scale: 1.04 } },
  tape: { desktop: { x: 4.85, y: -0.26, rot: 4, w: 2.1 }, portrait: { x: 1.75, y: 0.12, rot: 4, w: 2.96 } },
  cut: {
    axis: [1, 0, 0],
    strokes: 1,
    gap: 0.2,
    step: 0.4,
    toward: 0,
    freeze: 0.045,
    through: 0.12,
    dent: 0,
    maxPieces: 60,
    joint: null,
  },
  inside: { material: 'cheese', of: ['cheese', 'rind'], map: 'flat', core: [1, 0, 0] },
  body: { density: 0.9, grip: 1.1, bounce: 0, spinLoss: 6 },
  release: { fan: 0, push: 10, topple: 0.4, spin: 1.1, lift: 0 },
  effects: { kind: 'crumbs', amount: 5, colour: '#f9d66a' },
  sound: { cut: 'thud', gain: 1 },
};
