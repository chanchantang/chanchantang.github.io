import type { Crack, Wear } from './board';
import type { FoodId, SectionId } from './ingredients/types';
import type { Spray } from './fish/fish';
import type { Vec3 } from './math';

/** What the simulation reports each frame. Sound, water, marks and the page all react to these. */
export type SimEvent =
  | {
      type: 'swing';
      on: 'food' | 'fish' | 'board' | 'counter';
      food: FoodId | null;
      cuts: boolean;
      dodged: boolean;
      enters: number[];
      hits: number[];
      x: number;
      heat: number;
      /** how much of the whole food is under the blade, 0 to 1 */ size: number;
    }
  | {
      type: 'contact';
      on: 'food' | 'board' | 'counter' | 'tap';
      food: FoodId | null;
      x: number;
      y: number;
      yaw: number;
      stroke: number;
      heat: number;
      delay: number;
    }
  | { type: 'burst'; food: FoodId; at: Vec3; yaw: number }
  /** a blow on a spot of bare board that has been hit before, and the blow that breaks it */
  | { type: 'wear'; spot: Wear }
  | { type: 'break'; crack: Crack }
  | { type: 'slap'; x: number; y: number; power: number }
  | { type: 'spray'; drops: Spray }
  | { type: 'dodge' }
  | { type: 'caught' }
  | { type: 'cut'; food: FoodId; first: boolean }
  | { type: 'open'; section: SectionId; food: FoodId }
  | { type: 'reset' };

export type OpenedBy = 'cut' | 'label' | 'button';
export type PropAction = 'sound' | 'fresh';
/** What the kitchen tells the page. */
export interface KitchenEvents {
  /** how much of the loading is done, from 0 to 1 */ progress(share: number): void;
  ready(): void;
  open(section: SectionId, food: FoodId, from: OpenedBy): void;
  cut(food: FoodId, landed: boolean, first: boolean): void;
  prop(action: PropAction): void;
  broke(): void;
  failed(reason: string): void;
}
