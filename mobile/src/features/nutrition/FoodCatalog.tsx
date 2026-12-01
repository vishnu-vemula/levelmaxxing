import { catalogSeed, createFoodLookup, findStaples, type FoodLookupState, type FoodSeed } from '@levelmaxing/client-core/nutrition/catalog';
import { useEffect, useMemo, useState } from 'react';
import { createApiRequester } from '../../platform/api.ts';
import { SectionTitle } from '../../shared/ui.tsx';
import { useAccount } from '../session/index.ts';
import { Body, FoodAction, FoodField } from './ui.tsx';

export function FoodCatalog({ choose }: { choose(food: FoodSeed): void }) {
  const { environment: { api, publishableKey }, session: { accessToken } } = useAccount();
  const [query, setQuery] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [state, update] = useState<FoodLookupState>({});
  const lookup = useMemo(() => createFoodLookup(accessToken ? createApiRequester(api, accessToken, publishableKey) : null, update),
    [api, accessToken, publishableKey]);
  useEffect(() => { update({}); return () => lookup.cancel(); }, [lookup]);
  const offline = findStaples(query);
  const foods = [...offline, ...(state.foods ?? []).filter(row => !offline.some(item => item.fdcId === row.fdcId))];
  const preview = !query.trim() && !showAll;
  return <>
    <SectionTitle>Food catalog</SectionTitle>
    <FoodField label="Find a food" value={query} maxLength={80} onChangeText={value => {
      lookup.cancel(); update({}); setQuery(value);
    }} />
    <Body>Staples are available offline. Online search sends the food name to USDA FoodData Central.</Body>
    <FoodAction title="Search USDA online" disabled={state.busy || query.trim().length < 2} onPress={() => { void lookup.search(query); }} />
    <Body>{state.busy ? 'Searching USDA…' : state.message ?? (foods.length ? 'Nutrition per 100 g' : 'No matching offline staples.')}</Body>
    {(preview ? foods.slice(0, 3) : foods).map(food => <FoodAction key={food.fdcId} title={food.name + ' · ' + food.per100g.calories + ' kcal / 100 g'}
      onPress={() => choose(catalogSeed(food))} />)}
    {preview && <FoodAction title={'Show all ' + offline.length + ' staples'} onPress={() => setShowAll(true)} />}
    <Body>Match the preparation to the food you weighed. For homemade dishes, log the ingredients and cooking oil in Recipes.</Body>
  </>;
}
