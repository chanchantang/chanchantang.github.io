import type { IngredientProfile } from './types';

/** Rapid light taps, and a spill of little hollow rings. */
export const scallion: IngredientProfile = {
  id: 'scallion',
  section: 'skills',
  label: 'What I can do',
  name: 'Green onion',
  models: ['stalk0', 'stalk1', 'stalk2', 'stalk3'],
  place: { desktop: { x: 4.45, y: -1.85, rot: 5, scale: 0.76 }, portrait: { x: -0.4, y: -4.0, rot: 5, scale: 0.92 } },
  tape: { desktop: { x: 4.95, y: -3.2, rot: 3, w: 1.75 }, portrait: { x: -1.3, y: -5.16, rot: 3, w: 2.44 } },
  cut: {
    axis: [1, 0, 0],
    strokes: 7,
    gap: 0.05,
    step: 0.15,
    toward: -1,
    freeze: 0.006,
    through: 0.016,
    dent: 0,
    maxPieces: 90,
    joint: 0.42,
  },
  inside: { material: 'onionInside', of: ['scal'], map: 'grain', core: [1, 0, 0] },
  body: { density: 0.3, grip: 0.45, bounce: 0.12, spinLoss: 0.9 },
  release: { fan: 0, push: 6, topple: 7, spin: 5, lift: 2.4 },
  effects: { kind: 'none', amount: 0, colour: '#ffffff' },
  sound: { cut: 'tick', gain: 0.8 },
};
