import { maxFoodResults, objectValue, parseCatalogFood, type CatalogFood } from '@levelmaxing/contracts';
import { readJsonBody, unavailable } from './http.ts';

function foodFromUsda(input: unknown) {
  const row = objectValue(input);
  if (!row || !Array.isArray(row.foodNutrients)) return;
  const nutrients = row.foodNutrients.map(objectValue);
  function amount(id: number, unit: string) {
    const nutrient = nutrients.find(n => n?.nutrientId === id && typeof n.unitName === 'string' && n.unitName.toUpperCase() === unit);
    return nutrient?.value;
  }
  return parseCatalogFood({ fdcId: row.fdcId, name: row.description, per100g: {
    calories: amount(2048, 'KCAL') ?? amount(1008, 'KCAL') ?? amount(2047, 'KCAL'),
    protein: amount(1003, 'G'), carbs: amount(1005, 'G'), fat: amount(1004, 'G'),
  } });
}

export function createUsdaFoodSearch(key: string, upstream: typeof fetch = fetch) {
  return async (query: string, signal: AbortSignal) => {
    try {
      const response = await upstream('https://api.nal.usda.gov/fdc/v1/foods/search', {
        method: 'POST', headers: { 'X-Api-Key': key, 'Content-Type': 'application/json' },
        body: JSON.stringify({ query, pageSize: 20, dataType: ['Foundation', 'SR Legacy', 'Survey (FNDDS)'] }),
        redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(4500)]),
      });
      if (!response.ok) {
        void response.body?.cancel().catch(() => {});
        throw unavailable();
      }
      const foods = objectValue(await readJsonBody(response.body, 2 * 1024 * 1024))?.foods;
      if (!Array.isArray(foods)) throw unavailable();
      const results = new Map<number, CatalogFood>();
      for (const item of foods) {
        const food = foodFromUsda(item);
        if (food) results.set(food.fdcId, food);
        if (results.size === maxFoodResults) break;
      }
      return [...results.values()];
    } catch { throw unavailable(); }
  };
}
