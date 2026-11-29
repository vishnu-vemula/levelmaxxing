import {
  displayAmount, groceryShareText, groceryTotals, parseAmount, readPrice, recentFoods, recipePortion,
  recipeShareText, sameGrocery, sameRecipe, supportedMacros,
} from '@levelmaxing/client-core';
import type { Grocery, NutritionData, Recipe, RecipeIngredient } from '@levelmaxing/contracts';
import { useState } from 'react';
import { link } from '../../app/navigation.ts';
import { Button, downloadFile, Notice, Page, Panel, SubmitForm, text } from '../../shared/ui.tsx';
import { useWorkspace } from '../workspace/index.tsx';
import { createId, emptyNutrition, MacroFields, Macros, readMacroFields } from './common.tsx';

type Transact = (update: (current: NutritionData) => NutritionData) => Promise<void>;
type Ingredient = Omit<RecipeIngredient, 'macros'> & { macros?: RecipeIngredient['macros'] };
const blankIngredient = (): Ingredient => ({ id: createId(), name: '', amount: '' });

export function Recipes() {
  const section = useWorkspace('nutrition');
  const data = section.value ?? emptyNutrition;
  const [edit, setEdit] = useState<{ recipe?: Recipe; duplicate?: boolean }>();
  const transact: Transact = update => section.save(update(data));
  return <Page title="Recipes" description="Save ingredients and use calculated portions in your diary."
    actions={<a className="button secondary" href={link('nutrition')}>Food diary</a>}>
    {section.status === 'loading' || section.status === 'unavailable' ? <Notice error={section.status === 'unavailable'}>Recipe storage is opening or unavailable.</Notice> :
      <div className="split">
        <div className="stack">
          {data.recipes.length === 0 && <Panel title="Your recipes"><p>Recipes you save will appear here.</p></Panel>}
          {data.recipes.map(recipe => <Panel key={recipe.id} title={recipe.name}>
            <p>{displayAmount(recipe.servings)} servings · {recipe.ingredients.length} ingredients</p>
            <Macros value={recipePortion(recipe, 1)} />
            <div className="actions">
              <Button secondary onClick={() => setEdit({ recipe })}>Edit recipe</Button>
              <Button secondary onClick={() => setEdit({ recipe, duplicate: true })}>Duplicate</Button>
              <Button secondary onClick={() => downloadFile(recipeShareText(recipe), 'recipe.txt', 'text/plain')}>Download recipe</Button>
              <a className="button secondary" href={link('nutrition', { recipe: recipe.id })}>Log a portion</a>
            </div>
            <details><summary>Recipe actions</summary>
              <SubmitForm label="Add ingredients to groceries" onSave={() => transact(current => {
                if (!sameRecipe(recipe, current.recipes.find(item => item.id === recipe.id))) throw new Error('This recipe changed. Review it first.');
                const key = ({ name, amount }: { name: string; amount: string }) => JSON.stringify([name.toLowerCase(), amount.toLowerCase()]);
                const seen = new Set(current.groceries.filter(item => !item.checked).map(key));
                const additions: Grocery[] = [];
                for (const ingredient of recipe.ingredients) {
                  const identifier = key(ingredient);
                  if (seen.has(identifier)) continue;
                  seen.add(identifier);
                  additions.push({ id: createId(), name: ingredient.name, amount: ingredient.amount, checked: false, priceCents: null, store: '' });
                }
                return { ...current, groceries: [...current.groceries, ...additions] };
              })} />
              <SubmitForm label="Remove recipe" onSave={() => transact(current => {
                if (!sameRecipe(recipe, current.recipes.find(item => item.id === recipe.id))) throw new Error('This recipe changed. Review it first.');
                return { ...current, recipes: current.recipes.filter(item => item.id !== recipe.id) };
              })} />
            </details>
          </Panel>)}
        </div>
        {edit ? <RecipeEditor key={(edit.recipe?.id ?? 'new') + Boolean(edit.duplicate)} initial={edit.recipe} duplicate={edit.duplicate} data={data}
          transact={transact} close={() => setEdit(undefined)} /> : <Panel title="Create a recipe">
          <Button onClick={() => setEdit({})}>+ New recipe</Button></Panel>}
      </div>}
  </Page>;
}
function RecipeEditor({ initial, duplicate, data, transact, close }: {
  initial?: Recipe; duplicate?: boolean; data: NutritionData; transact: Transact; close: () => void;
}) {
  const [ingredients, setIngredients] = useState<Ingredient[]>(() => initial ? initial.ingredients.map(item => duplicate ? { ...item, id: createId() } : item) : [blankIngredient()]);
  const recent = recentFoods(data.meals, '', 8);
  const original = duplicate ? undefined : initial;
  return <Panel focusTitle title={original ? 'Edit ' + original.name : duplicate ? 'Duplicate recipe' : 'New recipe'}>
    <SubmitForm label="Save recipe" onSave={async fields => {
      const servings = parseAmount(text(fields, 'servings'), 10000, 0.000001);
      const name = text(fields, 'name');
      if (!servings || !name) throw new Error('Enter a name and a positive number of servings.');
      const recipe: Recipe = { id: original?.id ?? createId(), name, servings,
        ingredients: ingredients.map(item => {
          const label = text(fields, item.id + '-name');
          const amount = text(fields, item.id + '-amount');
          if (!label || !amount) throw new Error('Enter a name and amount for every ingredient.');
          return { id: item.id, name: label, amount, macros: readMacroFields(fields, item.id + '-', item.macros) };
        }) };
      if (!supportedMacros(recipePortion(recipe, 1))) throw new Error('The serving values are outside the supported range.');
      await transact(current => {
        if (original && !sameRecipe(original, current.recipes.find(item => item.id === original.id))) throw new Error('This recipe changed. Reopen it to edit the latest version.');
        return { ...current, recipes: original ? current.recipes.map(item => item.id === original.id ? recipe : item) : [...current.recipes, recipe] };
      });
      close();
    }}>
      <div className="fields"><label>Recipe name<input name="name" defaultValue={duplicate ? (initial?.name ?? '').slice(0, 115) + ' copy' : initial?.name} maxLength={120} required /></label>
        <label>Recipe yield (servings)<input name="servings" inputMode="decimal" defaultValue={initial?.servings ?? 1} required /></label></div>
      <p>Enter each ingredient’s nutrition for the full amount used in the recipe.</p>
      {ingredients.map((item, index) => <fieldset key={item.id} className="editor-row stack">
        <legend>Ingredient {index + 1}</legend>
        <div className="fields"><label>Ingredient name<input name={item.id + '-name'} defaultValue={item.name} maxLength={120} required /></label>
          <label>Amount<input name={item.id + '-amount'} defaultValue={item.amount} maxLength={120} required /></label></div>
        <MacroFields value={item.macros} prefix={item.id + '-'} />
        <Button secondary disabled={ingredients.length <= 1} onClick={() => setIngredients(value => value.filter(row => row.id !== item.id))}>Remove ingredient</Button>
      </fieldset>)}
      <Button secondary disabled={ingredients.length >= 100} onClick={() => setIngredients(value => [...value, blankIngredient()])}>+ Add ingredient</Button>
      {recent.length > 0 && <details><summary>Add a recent food as an ingredient</summary>{recent.map(food =>
        <Button key={food.id} secondary disabled={ingredients.length >= 100} onClick={() => setIngredients(value => [...value, {
          id: createId(), name: food.name, amount: displayAmount(food.quantity) + ' ' + food.unit, macros: food.macros,
        }])}>Add {food.name}</Button>)}</details>}
      <Button secondary onClick={close}>Cancel</Button>
    </SubmitForm>
  </Panel>;
}

export function Groceries() {
  const section = useWorkspace('nutrition');
  const data = section.value ?? emptyNutrition;
  const [selected, select] = useState<Grocery>();
  const [formCounter, newForm] = useState(0);
  const totals = groceryTotals(data.groceries);
  const transact: Transact = update => section.save(update(data));
  return <Page title="Groceries" description="Plan what to buy and record the prices you see."
    actions={<Button secondary disabled={!data.groceries.some(item => !item.checked)}
      onClick={() => downloadFile(groceryShareText(data.groceries), 'grocery-list.txt', 'text/plain')}>Download shopping list</Button>}>
    {section.status === 'loading' || section.status === 'unavailable' ? <Notice error={section.status === 'unavailable'}>Grocery storage is opening or unavailable.</Notice> :
      <div className="split">
        <Panel title="Shopping list"><p>{totals.checked} of {data.groceries.length} picked up{totals.priced > 0 ? ' · ' + (totals.cents / 100).toFixed(2) + ' in entered prices' : ''}</p>
          {data.groceries.map(item => <div className="list-row" key={item.id}>
            <div className="spread"><div><strong>{item.name}</strong><p>{item.amount}{item.checked ? ' · Picked up' : ''}
              {item.priceCents !== null ? ' · ' + (item.priceCents / 100).toFixed(2) + ' at ' + item.store : ''}</p></div>
              <Button secondary onClick={() => select(item)}>Edit {item.name}</Button></div>
            <SubmitForm label={item.checked ? 'Mark as needed' : 'Mark picked up'} onSave={() => transact(current => {
              if (!sameGrocery(item, current.groceries.find(row => row.id === item.id))) throw new Error('This item changed. Review it first.');
              return { ...current, groceries: current.groceries.map(row => row.id === item.id ? { ...item, checked: !item.checked } : row) };
            })} />
          </div>)}
          {!data.groceries.length && <p>Add an item here or send ingredients from a recipe.</p>}
        </Panel>
        <Panel title={selected ? 'Edit ' + selected.name : 'Add an item'}>
          <SubmitForm key={(selected?.id ?? 'new') + formCounter} label={selected ? 'Save item' : 'Add item'} onSave={async fields => {
            const priceCents = readPrice(text(fields, 'price'));
            const store = text(fields, 'store');
            const name = text(fields, 'name');
            const amount = text(fields, 'amount');
            if (!name || !amount) throw new Error('Enter an item name and amount.');
            if (priceCents === undefined || (priceCents !== null && !store)) throw new Error('Enter a valid price and the store where you saw it.');
            const item = { id: selected?.id ?? createId(), name, amount, priceCents, store, checked: selected?.checked ?? false };
            await transact(current => {
              if (selected && !sameGrocery(selected, current.groceries.find(row => row.id === selected.id))) throw new Error('This item changed. Reopen it before saving.');
              return { ...current, groceries: selected ? current.groceries.map(row => row.id === item.id ? item : row) : [...current.groceries, item] };
            });
            select(undefined); newForm(value => value + 1);
          }}>
            <label>Item name<input name="name" defaultValue={selected?.name} maxLength={120} required /></label>
            <label>Amount<input name="amount" defaultValue={selected?.amount} placeholder="2 cans" maxLength={120} required /></label>
            <label>Observed price<input name="price" inputMode="decimal" defaultValue={selected?.priceCents != null ? (selected.priceCents / 100).toFixed(2) : ''} /></label>
            <label>Store<input name="store" defaultValue={selected?.store} maxLength={120} /></label>
          </SubmitForm>
          {selected && <div className="actions"><Button secondary onClick={() => select(undefined)}>Cancel</Button>
            <details><summary>Remove item</summary><SubmitForm label="Confirm removal" onSave={async () => {
              await transact(current => {
                if (!sameGrocery(selected, current.groceries.find(row => row.id === selected.id))) throw new Error('This item changed. Reopen it before removing.');
                return { ...current, groceries: current.groceries.filter(item => item.id !== selected.id) };
              }); select(undefined);
            }} /></details>
          </div>}
        </Panel>
      </div>}
  </Page>;
}
