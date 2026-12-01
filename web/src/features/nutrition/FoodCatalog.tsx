import { catalogSeed, createFoodLookup, findStaples, type ApiRequester, type FoodLookupState, type FoodSeed } from '@levelmaxing/client-core';
import { useEffect, useMemo, useState } from 'react';
import { Button, Panel } from '../../shared/ui.tsx';

export function FoodCatalog({ request, choose }: { request: ApiRequester; choose(food: FoodSeed): void }) {
  const [query, setQuery] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [state, update] = useState<FoodLookupState>({});
  const lookup = useMemo(() => createFoodLookup(request, update), [request]);
  useEffect(() => () => lookup.cancel(), [lookup]);
  const offline = findStaples(query);
  const foods = [...offline, ...(state.foods ?? []).filter(row => !offline.some(item => item.fdcId === row.fdcId))];
  const preview = !query.trim() && !showAll;
  return <Panel title="Food catalog">
    <form className="stack" onSubmit={event => { event.preventDefault(); void lookup.search(query); }}>
      <label>Find a food<input type="search" maxLength={80} value={query} onChange={event => {
        lookup.cancel(); update({}); setQuery(event.target.value);
      }} /></label>
      <small>Staples are available offline. Online search sends the food name to USDA FoodData Central.</small>
      <Button secondary type="submit" disabled={state.busy || query.trim().length < 2}>Search USDA online</Button>
    </form>
    <p role="status">{state.busy ? 'Searching USDA…' : state.message ?? (foods.length ? 'Nutrition per 100 g' : 'No matching offline staples.')}</p>
    <ul className="plain-list">{(preview ? foods.slice(0, 3) : foods).map(food => <li key={food.fdcId}><Button secondary onClick={() => choose(catalogSeed(food))}>
      {food.name} · {food.per100g.calories} kcal / 100 g
    </Button></li>)}</ul>
    {preview && <Button secondary onClick={() => setShowAll(true)}>Show all {offline.length} staples</Button>}
    <p>Match the preparation to the food you weighed. For homemade dishes, log the ingredients and cooking oil in Recipes.</p>
  </Panel>;
}
