import { objectValue } from './index.ts';
import type { MacroAmount } from './workspace.ts';

export type CatalogFood = { fdcId: number; name: string; per100g: MacroAmount };
export const maxFoodResults = 12;

export function foodSearchTerm(raw: unknown): string | undefined {
  if (typeof raw !== 'string' || raw.length > 80 || /[\u0000-\u001f\u007f]/.test(raw)) return;
  const term = raw.trim().replace(/\s+/g, ' ');
  return term.length >= 2 ? term : undefined;
}

export function parseCatalogFood(input: unknown): CatalogFood | undefined {
  const row = objectValue(input);
  if (!row || typeof row.fdcId !== 'number' || !Number.isSafeInteger(row.fdcId) || row.fdcId < 1 ||
      typeof row.name !== 'string' || !row.name.trim() || row.name.length > 120 || /[\u0000-\u001f\u007f]/.test(row.name)) return;
  const macros = objectValue(row.per100g);
  function nutrient(value: unknown, max: number): value is number {
    return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= max;
  }
  if (!macros || !nutrient(macros.calories, 1000) || !nutrient(macros.protein, 100) ||
      !nutrient(macros.carbs, 100) || !nutrient(macros.fat, 100)) return;
  const { calories, protein, carbs, fat } = macros;
  return { fdcId: row.fdcId, name: row.name.trim(), per100g: { calories, protein, carbs, fat } };
}

export function parseFoodSearch(input: unknown): CatalogFood[] | undefined {
  const foods = objectValue(input)?.foods;
  if (!Array.isArray(foods) || foods.length > maxFoodResults) return;
  const parsed = foods.map(parseCatalogFood);
  if (parsed.some(row => !row) || new Set(parsed.map(row => row?.fdcId)).size !== parsed.length) return;
  return parsed as CatalogFood[];
}
