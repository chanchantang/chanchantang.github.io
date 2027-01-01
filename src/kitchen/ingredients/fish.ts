import type { IngredientProfile } from './types';

/** The easter egg. It dodges nearly every cut; fish/ holds how. */
export const fish: IngredientProfile = {
  id: 'fish',
  section: 'easter-egg',
  label: null,
  name: 'Fish',
  models: ['fish'],
  place: { desktop: { x: -3.55, y: 2.05, rot: 5, scale: 0.96 }, portrait: { x: -0.35, y: 4.75, rot: 0, scale: 1 } },
  tape: null,
  cut: {
    axis: [1, 0, 0],
    strokes: 4,
    gap: 0.115,
    step: 0.4,
    toward: 1,
    freeze: 0.015,
    through: 0.045,
    dent: 0.03,
    maxPieces: 48,
    joint: null,
  },
  inside: { material: 'fishInside', of: ['fish'], map: 'grain', core: [1, 0, 0] },
  body: { density: 0.55, grip: 0.46, bounce: 0.05, spinLoss: 1.6 },
  release: { fan: 8.5, push: 6, topple: 14, spin: 0.6, lift: 0 },
  effects: { kind: 'none', amount: 0, colour: '#ffffff' },
  sound: { cut: 'slide', gain: 1 },
};
