import type { IngredientProfile } from './types';

/** Hard. It sticks, cracks, and coins roll away on edge. */
export const carrot: IngredientProfile = {
  id: 'carrot',
  section: 'resume',
  label: 'My résumé',
  name: 'Carrot',
  models: ['carrot'],
  place: { desktop: { x: 0.5, y: -1.62, rot: 80, scale: 0.88 }, portrait: { x: 2.85, y: -1.95, rot: 82, scale: 0.74 } },
  tape: { desktop: { x: 1.2, y: -3.45, rot: 3, w: 1.4 }, portrait: { x: 2.6, y: -3.75, rot: -3, w: 1.9 } },
  cut: {
    axis: [1, 0, 0],
    strokes: 5,
    gap: 0.115,
    step: 0.19,
    toward: 1,
    freeze: 0.07,
    through: 0.03,
    dent: 0,
    maxPieces: 60,
    joint: null,
  },
  inside: { material: 'carrotInside', of: ['carrot'], map: 'grain', core: [1, 0, 0] },
  body: { density: 0.75, grip: 0.55, bounce: 0.12, spinLoss: 0.7 },
  release: { fan: 9, push: 6, topple: 2.6, spin: 3.4, lift: 1.6 },
  effects: { kind: 'crumbs', amount: 8, colour: '#f59a35' },
  sound: { cut: 'crack', gain: 1 },
};
