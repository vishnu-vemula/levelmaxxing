import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  activitySummary, alternativesFor, catalogSeed, createApiRequester, createFoodLookup, emptyTraining, exerciseType, findStaples,
  finishWorkout, labelNutrition, makeProgram, programDaysLogged, reviewedFoodSource, saveProgram, searchFoodCatalog,
  setWorkoutLog, startWorkout, starterRoutines, type FoodLookupState,
} from '@levelmaxing/client-core';
import { parseCatalogFood, parseFoodSearch, parseWorkspaceValue } from '@levelmaxing/contracts';
import { createLocalApp } from '../backend/src/local.ts';
import { createUsdaFoodSearch } from '../backend/src/platform/usda.ts';

const participant = 'food-catalog-fixture-participant-01';
const operator = 'food-catalog-fixture-operator-0001';
const signal = new AbortController().signal;

test('food lookup authorizes before contacting USDA and scales a complete 100 g result into a diary snapshot', async () => {
  const nutrients = [
    { nutrientId: 2048, unitName: 'KCAL', value: 130 }, { nutrientId: 2047, unitName: 'KCAL', value: 131 },
    { nutrientId: 1003, unitName: 'G', value: 2.69 }, { nutrientId: 1005, unitName: 'G', value: 28.17 },
    { nutrientId: 1004, unitName: 'G', value: 0 },
  ];
  const row = { fdcId: 123, description: 'Fixture cooked rice', foodNutrients: nutrients };
  let calls = 0;
  const provider = createUsdaFoodSearch('test-only', async (url, init) => {
    calls++;
    assert.equal(String(url), 'https://api.nal.usda.gov/fdc/v1/foods/search');
    assert.deepEqual(init?.headers, { 'X-Api-Key': 'test-only', 'Content-Type': 'application/json' });
    assert.deepEqual(JSON.parse(String(init?.body)), { query: 'cooked rice', pageSize: 20, dataType: ['Foundation', 'SR Legacy', 'Survey (FNDDS)'] });
    return Response.json({ foods: [row, row, { ...row, fdcId: 124, foodNutrients: nutrients.slice(0, -1) },
      { ...row, fdcId: 125, foodNutrients: nutrients.map(n => ({ ...n, unitName: 'kJ' })) }] });
  });
  const app = createLocalApp({ participantToken: participant, operatorToken: operator, foodCatalog: provider });
  const fetcher: typeof fetch = (url, init) => app(new Request(url, init));
  const client = (token: string) => createApiRequester('https://fixture.test/', token, undefined, fetcher);
  for (const token of ['invalid', operator]) {
    await assert.rejects(client(token)('v1/foods/search', parseFoodSearch, signal, { query: 'cooked rice' }));
  }
  await assert.rejects(client(participant)('v1/foods/search', parseFoodSearch, signal, { query: '\n' }));
  assert.equal(calls, 0);
  const foods = await searchFoodCatalog(client(participant), ' cooked  rice ', signal);
  assert.equal(calls, 1);
  assert.equal(foods.length, 1);
  const seed = catalogSeed(foods[0]!);
  assert.equal(seed.source, 'USDA FoodData Central #123');
  const macros = labelNutrition(seed.macros, 150, 100, 'kcal');
  assert.deepEqual(macros, { calories: 195, protein: 4.035, carbs: 42.255, fat: 0 });
  const meal = { ...seed, id: randomUUID(), date: '2026-12-01', meal: 'Lunch', quantity: 150, macros };
  const value = { meals: [meal], recipes: [], groceries: [] };
  const response = await client(participant)('v1/workspace/save', data => data, signal, {
    section: 'nutrition', expect: 0, operationId: randomUUID(), value,
  });
  assert.deepEqual((response as { snapshot: { value: unknown } }).snapshot.value, value);
  assert.equal(reviewedFoodSource(seed, seed.name, 'g', 100, seed.macros), seed.source);
  assert.match(reviewedFoodSource(seed, seed.name, 'g', 100, { ...seed.macros, fat: 1 }), /^Edited from USDA/);
});

test('offline foods retain preparations and independent nutrient snapshots when lookup is unavailable or cancelled', async () => {
  for (const food of findStaples('')) assert.deepEqual(parseCatalogFood(food), food);
  assert.equal(findStaples('rice raw')[0]?.per100g.calories, 365);
  assert.equal(findStaples('cooked rice')[0]?.per100g.calories, 130);
  assert.equal(findStaples('no matches').length, 0);
  await assert.rejects(searchFoodCatalog(null, 'rice', signal), /offline food/);
  let release!: () => void;
  const waiting = new Promise<void>(resolve => { release = resolve; });
  const states: FoodLookupState[] = [];
  const lookup = createFoodLookup(async (_route, decode) => {
    await waiting;
    return decode({ foods: findStaples('rice') })!;
  }, state => states.push(state));
  const pending = lookup.search('rice');
  lookup.cancel();
  release();
  await pending;
  assert.deepEqual(states, [{ busy: true }]);
});

test('all levels save, log and round-trip through v1, counting distinct plan days inside the selected window', () => {
  const today = new Date(2026, 11, 1, 12);
  assert.deepEqual(starterRoutines.map(r => r.level), ['Beginner', 'Intermediate', 'Advanced']);
  for (const routine of starterRoutines) {
    const program = makeProgram(randomUUID, routine);
    let training = saveProgram(emptyTraining, program);
    const [day] = program.days;
    assert.ok(day);
    for (const item of program.days.flatMap(d => d.exercises)) assert.ok(exerciseType(item.name));
    training = startWorkout(training, program.id, day.id, randomUUID(), +today);
    training = setWorkoutLog(training, day.exercises[0]!.id, { id: randomUUID(), reps: 8, grams: 0 }, +today);
    training = finishWorkout(training, training.session!.id, +today + 1000);
    assert.deepEqual(parseWorkspaceValue('training', JSON.parse(JSON.stringify(training))), training);
    const done = training.history[0]!;
    const history = [done, { ...done, id: randomUUID() }, { ...done, dayId: program.days[1]!.id, finishedAt: new Date(2026, 10, 24, 12).toISOString() }];
    assert.equal(programDaysLogged(program, history, today), 1);
    assert.equal(programDaysLogged(program, [{ ...done, programId: randomUUID() }], today), 0);
  }
  assert.deepEqual(alternativesFor('Chair sit-to-stand'), ['Hand-assisted chair stand']);
  const rows = ['Walking', 'Cycling', 'Balance practice', 'My class'].map(name =>
    ({ id: randomUUID(), name, minutes: 10, date: '2026-12-01' }));
  const summary = activitySummary([...rows, { ...rows[0]!, date: '2026-11-20' }], ['2026-12-01']);
  assert.equal(summary.minutes, 40);
  assert.deepEqual(Object.fromEntries(summary.byType), { Aerobic: 20, Balance: 10, 'Other activity': 10 });
});
