import type { ChainRow } from '@/lib/food/chainDatabase';
import type { NutritionValues } from '@/types';

/**
 * The strongest protein orders on a restaurant's menu for what is left of the
 * day. Works from the menus bundled in the app, so every number is the
 * restaurant's own published one.
 */

export interface MenuPick {
  id: string;
  chain: string;
  name: string;
  serving: string;
  nutrition: NutritionValues;
  /** Share of the item's calories that come from protein, 0–1. */
  proteinShare: number;
  /** How much of the protein still to go this covers, 0–1. Null when none is left to cover. */
  covers: number | null;
  score: number;
}

/** A single order for one person: enough to be a meal, not a platter. */
const MIN_KCAL = 150;
const MAX_KCAL = 950;
const MIN_PROTEIN = 15;
/** With the day nearly full, only light orders are worth showing. */
export const LIGHT_KCAL = 400;
const SLACK_KCAL = 25;

/** Sauces, drinks sold by the jug, and food meant for a table of people. */
const NOT_A_MEAL = /\b(sauce|dressing|dip|packet|syrup|creamer|catering|family|party|tray|platter for|gallon|bucket|box of|dozen|whole (pizza|pie|cake)|\d{2,}\s?(pc|pcs|piece|pieces|ct|count|pack)|(1[2-9]|[2-9]\d)\s?(nuggets|tenders|wings|strips))\b/i;
const SIZE_WORDS = /\b(small|medium|large|regular|mini|kids?|junior|jr|half|whole|footlong|6 ?inch|12 ?inch|\d+ ?(oz|pc|pcs|piece|pieces|ct|count|inch|in))\b/gi;

/** A row whose macros do not add up to its calories is a typo in the source, not a find. */
function addsUp(kcal: number, protein: number, carbs: number, fat: number): boolean {
  const fromMacros = protein * 4 + carbs * 4 + fat * 9;
  return Math.abs(fromMacros - kcal) <= kcal * 0.15;
}

function isMeal(row: ChainRow): boolean {
  const [, , name, serving, kcal, protein, carbs, fat] = row;
  return kcal >= MIN_KCAL && kcal <= MAX_KCAL && protein >= MIN_PROTEIN && addsUp(kcal, protein, carbs, fat) && !NOT_A_MEAL.test(name) && !NOT_A_MEAL.test(serving);
}

/** The same item in another size is the same idea; only the best of them is shown. */
function family(name: string): string {
  return name
    .toLowerCase()
    .replace(SIZE_WORDS, '')
    .replace(/\b(sandwich|burger|meal|combo)\b/g, '')
    .replace(/[^a-z]+/g, ' ')
    .trim();
}

/** The most calories an order may have, given what is left of the day. */
export function calorieCeiling(remainingCalories: number): number {
  return (remainingCalories < LIGHT_KCAL ? LIGHT_KCAL : remainingCalories) + SLACK_KCAL;
}

/**
 * The best protein orders from one menu. An order scores by the protein it
 * adds toward what is still missing, weighted by how much of it is protein, so
 * a lean 40 g beats a heavy 55 g. Nothing over the calories left is offered
 * (or over a light meal, once the day is nearly full).
 */
export function proteinPicks(rows: readonly ChainRow[], remaining: NutritionValues, limit = 3): MenuPick[] {
  const ceiling = calorieCeiling(remaining.calories);
  const best = new Map<string, MenuPick>();
  for (const row of rows) {
    if (!isMeal(row)) continue;
    const [id, chain, name, serving, calories, protein, carbs, fat] = row;
    if (calories > ceiling) continue;
    const proteinShare = Math.min(1, (protein * 4) / calories);
    // Protein past what is left still counts, but only a little.
    const toward = remaining.protein > 0 ? Math.min(protein, remaining.protein) + Math.max(0, protein - remaining.protein) * 0.25 : protein * 0.5;
    const score = toward * (0.2 + 2 * proteinShare);
    const pick: MenuPick = { id, chain, name, serving, nutrition: { calories, protein, carbs, fat }, proteinShare, covers: remaining.protein > 0 ? Math.min(1, protein / remaining.protein) : null, score };
    const key = family(name);
    const known = best.get(key);
    if (!known || pick.score > known.score) best.set(key, pick);
  }
  // Two rows with the same calories and protein are one dish listed twice.
  const seen = new Set<string>();
  return [...best.values()]
    .sort((a, b) => b.score - a.score || a.nutrition.calories - b.nutrition.calories)
    .filter((pick) => {
      const twin = `${pick.nutrition.calories}|${pick.nutrition.protein}`;
      if (seen.has(twin)) return false;
      seen.add(twin);
      return true;
    })
    .slice(0, limit);
}

/** The single best order from each of several menus, best first. */
export function bestAcross(menus: readonly (readonly ChainRow[])[], remaining: NutritionValues, limit = 3): MenuPick[] {
  return menus
    .map((rows) => proteinPicks(rows, remaining, 1)[0])
    .filter((pick): pick is MenuPick => Boolean(pick))
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}
