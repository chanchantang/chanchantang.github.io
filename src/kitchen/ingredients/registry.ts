import { carrot } from './carrot';
import { cheese } from './cheese';
import { eggplant } from './eggplant';
import { fish } from './fish';
import { scallion } from './scallion';
import { tomato } from './tomato';
import type { FoodId, IngredientProfile } from './types';

/** In reading order, which is also the keyboard order. To change what an ingredient opens, edit `section` in its file. */
export const INGREDIENTS: readonly IngredientProfile[] = [tomato, cheese, eggplant, carrot, scallion, fish];
export const profileOf = (id: FoodId): IngredientProfile => INGREDIENTS.find((p) => p.id === id)!;
