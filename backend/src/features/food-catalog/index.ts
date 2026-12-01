import { foodSearchTerm, objectValue, type CatalogFood } from '@levelmaxing/contracts';
import { HttpProblem, json, readJson } from '../../platform/http.ts';

export type FoodCatalog = (term: string, signal: AbortSignal) => Promise<CatalogFood[]>;

export function foodSearchHandler(search?: FoodCatalog) {
  return async (request: Request) => {
    const term = foodSearchTerm(objectValue(await readJson(request, 512))?.query);
    if (!term) throw new HttpProblem(400, 'invalid_food_query', 'Enter a food name between 2 and 80 characters');
    if (!search) throw new HttpProblem(503, 'food_catalog_unconfigured', 'Online food search is unavailable');
    return json({ foods: await search(term, request.signal) });
  };
}
