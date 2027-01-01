import type { SoundName } from '../audio/synth';
import type { LayoutId } from '../config';

export type FoodId = 'tomato' | 'eggplant' | 'carrot' | 'cheese' | 'scallion' | 'fish';
export type SectionId = 'about' | 'projects' | 'resume' | 'experience' | 'skills' | 'easter-egg';
export interface Placement {
  x: number;
  y: number;
  rot: number;
  scale: number;
}
export interface Tape {
  x: number;
  y: number;
  rot: number;
  w: number;
}

/** Everything that makes one ingredient different. Shared systems read this; none of them mention an ingredient by name. */
export interface IngredientProfile {
  id: FoodId;
  /** The window its first cut opens. */
  section: SectionId;
  /** Text on its tape, or null for no tape. */
  label: string | null;
  /** Spoken name, for the hidden button. */
  name: string;
  /** Model groups. Each group starts as its own loose object. */
  models: string[];
  place: Record<LayoutId, Placement>;
  tape: Record<LayoutId, Tape> | null;
  cut: {
    /** Direction across which it is sliced while whole, in its own space. Null means any direction. */
    axis: [number, number, number] | null;
    /** Strokes for one click on uncut food, the pause between them (s) and how far each one moves along. */
    strokes: number;
    gap: number;
    step: number;
    /** End the knife works toward, which stays held; slices fall away on the other side. 1, -1, or 0 for the usual hand: from right to left. */
    toward: 1 | -1 | 0;
    /** Pause as the blade meets the surface (s), time to push through to the board (s), and how far the skin gives way first. */
    freeze: number;
    through: number;
    dent: number;
    /** Pieces that may lie about. After that the smallest crumb is brushed off to make room for each new one. */
    maxPieces: number;
    /** Parts that are no longer joined fall apart (leaves), beyond this point along the axis. */
    joint: number | null;
  };
  /** What cut faces show. `core` is the direction its insides run in, in its own space. */
  inside: { material: string; of: string[]; map: 'grain' | 'flat'; core: [number, number, number] };
  body: {
    density: number;
    grip: number;
    bounce: number;
    spinLoss: number;
    /** Flattens the spot it rests on by this much, so round food can lie at an angle. */ foot?: number;
  };
  /** What happens to a freed slice: slide away, fall over, and turn. `fan` is how far the first piece of a run is pushed clear; 0 lets pieces scatter instead. */
  release: { fan: number; push: number; topple: number; spin: number; lift: number };
  effects: { kind: 'juice' | 'seeds' | 'crumbs' | 'none'; amount: number; colour: string };
  sound: { cut: SoundName; gain: number };
}
