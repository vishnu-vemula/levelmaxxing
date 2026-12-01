import { foodSearchTerm, parseFoodSearch, type CatalogFood, type FoodLog, type MacroAmount } from '@levelmaxing/contracts';
import { ApiFailure, type ApiRequester } from '../http.ts';

// USDA FoodData Central, SR Legacy. IDs identify the exact preparation and edible portion.
const staples: CatalogFood[] = ([
  [168878, 'White long-grain rice, enriched, cooked', 130, 2.69, 28.17, 0.28],
  [168877, 'White long-grain rice, enriched, raw', 365, 7.13, 79.95, 0.66],
  [172421, 'Lentils, boiled without salt', 116, 9.02, 20.13, 0.38],
  [173800, 'Chickpeas, canned and drained', 139, 7.05, 22.5, 2.77],
  [173424, 'Whole egg, hard-boiled, shell removed', 155, 12.58, 1.12, 10.61],
  [171477, 'Chicken breast, roasted, meat only', 165, 31.02, 0, 3.57],
  [170894, 'Greek yogurt, plain, nonfat', 59, 10.19, 3.6, 0.39],
  [171284, 'Plain whole-milk yogurt', 61, 3.47, 4.66, 3.25],
  [170457, 'Red ripe tomatoes, raw', 18, 0.88, 3.89, 0.2],
  [170000, 'Onions, raw', 40, 1.1, 9.34, 0.1],
  [168462, 'Spinach, raw', 23, 2.86, 3.63, 0.39],
  [171413, 'Olive oil', 884, 0, 0, 100],
  [172688, 'Whole-wheat bread, commercially prepared', 252, 12.45, 42.71, 3.5],
] as const).map(([fdcId, name, calories, protein, carbs, fat]) => ({
  fdcId, name, per100g: { calories, protein, carbs, fat },
}));

export function findStaples(query: string) {
  const words = query.trim().toLowerCase().split(/\s+/);
  return staples.filter(item => {
    const terms = item.name.toLowerCase() + ' ' + (stapleAliases[item.fdcId] ?? '');
    return words.every(word => terms.includes(word));
  });
}

const stapleAliases: Record<number, string> = {
  168878: 'chawal cooked rice', 168877: 'chawal dry rice', 172421: 'dal daal cooked lentils',
  173800: 'chana garbanzo', 173424: 'anda boiled egg', 171284: 'dahi curd',
  168462: 'palak', 170457: 'tamatar', 170000: 'pyaz pyaaz',
};

export type FoodSeed = Pick<FoodLog, 'id' | 'name' | 'source' | 'macros' | 'unit' | 'quantity'>;

export function catalogSeed(food: CatalogFood): FoodSeed {
  return { id: 'fdc-' + food.fdcId, name: food.name, source: 'USDA FoodData Central #' + food.fdcId,
    quantity: 100, unit: 'g', macros: { ...food.per100g } };
}

export function reviewedFoodSource(seed: FoodSeed, name: string, unit: string, basis: number, macros: MacroAmount) {
  if (!seed.source.startsWith('USDA FoodData Central #')) return seed.source;
  const original = seed.macros;
  const unchanged = name === seed.name && unit === seed.unit && basis === seed.quantity &&
    macros.calories === original.calories && macros.protein === original.protein && macros.carbs === original.carbs && macros.fat === original.fat;
  return unchanged ? seed.source : 'Edited from ' + seed.source;
}

export async function searchFoodCatalog(request: ApiRequester | null, raw: string, signal: AbortSignal) {
  const query = foodSearchTerm(raw);
  if (!query) throw new Error('Enter a food name between 2 and 80 characters.');
  try {
    if (!request) throw new Error();
    return await request('v1/foods/search', parseFoodSearch, signal, { query });
  } catch (error) {
    if (error instanceof ApiFailure && error.code === 'food_catalog_unconfigured') {
      throw new Error('Online USDA search is not configured. Choose an offline food or enter a label.');
    }
    throw new Error('Online USDA search is unavailable. Retry, choose an offline food or enter a label.');
  }
}

export type FoodLookupState = { busy?: boolean; message?: string; foods?: CatalogFood[] };

export function createFoodLookup(request: ApiRequester | null, update: (value: FoodLookupState) => void) {
  let active: AbortController | undefined;
  function cancel() { active?.abort(); }
  return {
    cancel,
    async search(query: string) {
      cancel();
      const controller = new AbortController();
      active = controller;
      update({ busy: true });
      try {
        const foods = await searchFoodCatalog(request, query, controller.signal);
        if (!controller.signal.aborted) update({ foods, message: foods.length ? undefined : 'No matching foods with complete nutrition.' });
      } catch (error) {
        if (!controller.signal.aborted) update({ message: error instanceof Error ? error.message : 'Food search failed.' });
      }
    },
  };
}
