import {
  codeFromSource, copyFoodLogs, displayAmount, findBarcode, foodGroups, fullDate, labelNutrition,
  mealName, mealNames, parseAmount, readBarcode, recentFoods, recipePortion, sameFoodLog, sameRecipe,
  selectedDate, shiftDate, sumMacros, supportedMacros, weekDays, type MealName,
} from '@levelmaxing/client-core';
import type { FoodLog, NutritionData, Recipe } from '@levelmaxing/contracts';
import { useEffect, useMemo, useRef, useState } from 'react';
import { go, link } from '../../app/navigation.ts';
import { Button, Notice, Page, Panel, SubmitForm, text } from '../../shared/ui.tsx';
import { useWorkspace } from '../workspace/index.tsx';
import { createId, emptyNutrition, MacroFields, Macros, readMacroFields } from './common.tsx';
import { reviewedFoodSource, type ApiRequester, type FoodSeed } from '@levelmaxing/client-core';
import { FoodCatalog } from './FoodCatalog.tsx';

type Draft = { meal: MealName; original?: FoodLog; seed?: FoodSeed; recipe?: Recipe; label?: boolean };
type Transact = (update: (current: NutritionData) => NutritionData) => Promise<void>;

function MealSelect({ meal }: { meal: MealName }) {
  return <label>Meal<select name="meal" defaultValue={meal}>{mealNames.map(item => <option key={item}>{item}</option>)}</select></label>;
}
function CopyFood({ rows, day, meal, transact }: { rows: FoodLog[]; day: string; meal: MealName; transact: Transact }) {
  return <details><summary>{rows.length === 1 ? 'Copy food' : 'Copy meal'}</summary><SubmitForm label="Save copy" onSave={data => transact(current => {
    const copy = copyFoodLogs(current, rows, { date: text(data, 'date'), meal: mealName(text(data, 'meal')) }, createId);
    if (!copy) throw new Error('The selected food changed. Review the current entries before copying.');
    return copy;
  })}>
    <div className="fields"><label>Copy to date<input name="date" type="date" defaultValue={shiftDate(day, 1)} required /></label><MealSelect meal={meal} /></div>
  </SubmitForm></details>;
}

export function Diary({ day, recipeId, request }: { day: string | null; recipeId: string | null; request: ApiRequester }) {
  const date = selectedDate(day);
  return <DatedDiary key={date + (recipeId ?? "")} date={date} recipeId={recipeId} request={request} />;
}
function DatedDiary({ date, recipeId, request }: { date: string; recipeId: string | null; request: ApiRequester }) {
  const section = useWorkspace('nutrition');
  const target = useWorkspace('profile').value?.calories;
  const data = section.value ?? emptyNutrition;
  const groups = useMemo(() => foodGroups(data.meals, date), [data.meals, date]);
  const total = useMemo(() => sumMacros(Object.values(groups).flatMap(rows => rows.map(row => row.macros))), [groups]);
  const [override, setDraft] = useState<Draft | null>();
  const linked = data.recipes.find(item => item.id === recipeId);
  const draft: Draft | null | undefined = override === undefined && linked ? { meal: 'Breakfast', recipe: linked } : override;
  const [feedLimit, setFeedLimit] = useState(20);
  const transact: Transact = update => section.save(update(data));
  return <Page title="Nutrition" description={fullDate(date)}
    actions={<div className="actions"><a className="button secondary" href={link('recipes')}>Recipes</a><Button onClick={() => setDraft({ meal: 'Breakfast' })}>+ Log food</Button></div>}>
    {section.status === 'loading' || section.status === 'unavailable' ? <Notice error={section.status === 'unavailable'}>Opening nutrition storage…</Notice> :
      <div className="stack">
        <Panel title="Daily totals">
          <div className="spread date-toolbar">
            <a className="button secondary" aria-label="Previous day" href={link('nutrition', { date: shiftDate(date, -1) })}>←</a>
            <div className="calendar"><label className="sr-only" htmlFor="diary-date">Diary date</label>
              {weekDays(date).map(item => <a className="calendar-date" key={item.key} href={link('nutrition', { date: item.key })} aria-label={item.label} aria-current={item.key === date ? 'date' : undefined}>
                <small>{item.weekday}</small>{item.day}</a>)}
            </div>
            <a className="button secondary" aria-label="Next day" href={link('nutrition', { date: shiftDate(date, 1) })}>→</a>
          </div>
          <div className="actions"><input id="diary-date" type="date" value={date} onChange={event => {
            const next = selectedDate(event.target.value, '');
            if (next) go('nutrition', { date: next });
          }} /><a className="button secondary" href={link('nutrition')}>Today</a></div>
          <Macros value={total} />
          {target && <><progress value={Math.min(total.calories, target)} max={target} aria-label="Calorie target" />
            <p>{displayAmount(total.calories)} of {displayAmount(target)} kcal target</p></>}
        </Panel>
        <div className="split">
          <div className="stack">{mealNames.map(meal => <Panel key={meal} title={meal}>
            {groups[meal].length === 0 ? <p>Nothing logged.</p> : <>
              <p>{displayAmount(sumMacros(groups[meal].map(item => item.macros)).calories)} kcal</p>
              {groups[meal].slice(0, feedLimit).map(item => <div key={item.id} className="list-row">
                <div className="spread"><div><strong>{item.name}</strong><p>{displayAmount(item.quantity)} {item.unit} · {displayAmount(item.macros.calories)} kcal · {item.source}</p></div>
                  <Button secondary onClick={() => setDraft({ meal, original: item, seed: item })}>Edit {item.name}</Button></div>
                <CopyFood rows={[item]} day={date} meal={meal} transact={transact} />
                <details><summary>Remove food</summary><p>Remove {item.name} from your diary.</p>
                  <SubmitForm label="Confirm removal" onSave={() => transact(current => {
                    if (!sameFoodLog(item, current.meals.find(row => row.id === item.id))) throw new Error('This food changed. Review it before removing.');
                    return { ...current, meals: current.meals.filter(row => row.id !== item.id) };
                  })} /></details>
              </div>)}
              {groups[meal].length > feedLimit && <Button secondary onClick={() => setFeedLimit(feedLimit + 20)}>Show more</Button>}
              {groups[meal].length > 1 && <CopyFood rows={groups[meal]} day={date} meal={meal} transact={transact} />}
            </>}
            <div className="actions"><Button secondary onClick={() => setDraft({ meal })}>+ Add to {meal}</Button>
              {groups[meal].length > 0 && <a className="button secondary" href={link('archive', { kind: 'meals' })}>Archive entries</a>}</div>
          </Panel>)}</div>
          <div className="stack">
            {draft ? <FoodEditor key={[draft.original?.id, draft.seed?.id, draft.recipe?.id, draft.label, draft.meal].join('/')}
              draft={draft} date={date} transact={transact} onDone={() => setDraft(null)} /> :
              <Panel title="Log food"><div className="stack"><Button onClick={() => setDraft({ meal: 'Breakfast' })}>Manual entry</Button>
                <Button secondary onClick={() => setDraft({ meal: 'Breakfast', label: true })}>Enter a package label</Button></div></Panel>}
            <RecentFoods data={data} onChoose={seed => setDraft({ meal: seed.meal, seed })} />
            <FoodCatalog request={request} choose={seed => setDraft({ meal: draft?.meal ?? 'Breakfast', seed })} />
            {data.recipes.length > 0 && <Panel title="Saved recipes"><SubmitForm label="Use recipe" onSave={fields => {
              const recipe = data.recipes.find(item => item.id === text(fields, 'recipe'));
              if (!recipe) throw new Error('This recipe is no longer available.');
              setDraft({ meal: 'Breakfast', recipe });
            }}><label>Recipe<select name="recipe">{data.recipes.map(recipe => <option key={recipe.id} value={recipe.id}>{recipe.name}</option>)}</select></label></SubmitForm></Panel>}
          </div>
        </div>
      </div>}
  </Page>;
}

function RecentFoods({ data, onChoose }: { data: NutritionData; onChoose: (food: FoodLog) => void }) {
  const [query, setQuery] = useState('');
  const matches = useMemo(() => recentFoods(data.meals, query, 8), [data.meals, query]);
  return <Panel title="Recent foods">
    <label>Search personal foods<input type="search" value={query} onChange={event => setQuery(event.target.value)} maxLength={120} /></label>
    {matches.map(food => <Button key={food.id} secondary onClick={() => onChoose(food)}>Use {food.name}</Button>)}
    {matches.length === 0 && <p>No matching foods in your diary.</p>}
    <details><summary>Find by typed barcode</summary>
      <SubmitForm label="Find barcode" onSave={form => {
        const raw = text(form, 'barcode');
        if (!readBarcode(raw)) throw new Error('Enter a valid UPC or EAN barcode.');
        const food = findBarcode(data.meals, raw);
        if (!food) throw new Error('No saved food matches this code. Use package label entry to add it.');
        onChoose(food);
      }}><label>Barcode<input name="barcode" inputMode="numeric" maxLength={14} required /></label></SubmitForm>
    </details>
  </Panel>;
}
function FoodEditor({ draft, date, transact, onDone }: { draft: Draft; date: string; transact: Transact; onDone: () => void }) {
  const { original, seed, recipe, label } = draft;
  const catalog = seed?.id.startsWith('fdc-');
  const [basis, setBasis] = useState('serving');
  const [review, setReview] = useState<FoodLog>();
  const preview = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (review) preview.current?.focus(); }, [review]);
  const suggestedUnit = basis === '100g' ? 'g' : basis === '100ml' ? 'ml' : 'serving';
  return <Panel focusTitle title={original ? 'Edit ' + original.name : recipe ? 'Log ' + recipe.name : label ? 'Package label' : 'Food entry'}>
    <div hidden={Boolean(review)}>
      <SubmitForm label="Review food" success="" onSave={fields => {
        const name = recipe?.name ?? text(fields, 'name');
        const quantity = parseAmount(text(fields, 'quantity'), 1_000_000, 0.000001);
        const unit = recipe ? 'serving' : text(fields, 'unit');
        const barcode = text(fields, 'barcode');
        const targetDate = selectedDate(text(fields, 'date'), '');
        if (quantity === undefined || !name || !unit || !targetDate) throw new Error('Enter a food name, positive quantity, unit and valid date.');
        if (barcode && !readBarcode(barcode)) throw new Error('The barcode check digit is invalid.');
        const basisQuantity = label ? (basis === 'serving' ? 1 : 100) : parseAmount(text(fields, 'basisQuantity'), 1_000_000, 0.000001);
        if (!recipe && basisQuantity === undefined) throw new Error('Enter the amount described by the nutrition values.');
        const reported = recipe ? undefined : readMacroFields(fields, '', seed?.macros);
        const macros = recipe ? recipePortion(recipe, quantity) : labelNutrition(reported!,
          quantity, basisQuantity!, text(fields, 'energy') === 'kJ' ? 'kJ' : 'kcal');
        if (!supportedMacros(macros)) throw new Error('The portion produces nutrition values outside the supported range.');
        setReview({ id: original?.id ?? createId(), name, date: targetDate, meal: mealName(text(fields, 'meal')), quantity, unit, macros,
          source: recipe ? 'Saved recipe' : label ? barcode ? 'Package label · ' + barcode : 'Package label'
            : seed && reported ? reviewedFoodSource(seed, name, unit, basisQuantity!, reported) : 'Manual entry' });
      }}>
        {!recipe && <label>Food name<input name="name" defaultValue={seed?.name} maxLength={120} required /></label>}
        <div className="fields"><label>Date<input name="date" type="date" defaultValue={date} required /></label><MealSelect meal={draft.meal} /></div>
        {label && <div className="stack">
          <label>Barcode (optional)<input name="barcode" inputMode="numeric" defaultValue={seed && codeFromSource(seed.source)} maxLength={14} /></label>
          <div className="fields"><label>Label values per<select value={basis} onChange={event => setBasis(event.target.value)}>
            <option value="serving">Serving</option><option value="100g">100 g</option><option value="100ml">100 ml</option>
          </select></label><label>Energy unit<select name="energy"><option>kcal</option><option>kJ</option></select></label></div>
        </div>}
        <div className="fields">
          <label>{recipe ? 'Servings eaten' : catalog ? 'Grams eaten' : 'Amount eaten'}<input name="quantity" inputMode="decimal" defaultValue={seed?.quantity ?? 1} required /></label>
          {!recipe && <label>Unit<input key={label ? suggestedUnit : 'manual'} name="unit" maxLength={50}
            defaultValue={label ? suggestedUnit : seed?.unit ?? 'serving'} required readOnly={label || catalog} /></label>}
        </div>
        {recipe ? <Macros value={recipePortion(recipe, 1)} /> : <>
          {!label && <label>Amount described by the nutrition values<input name="basisQuantity" inputMode="decimal" defaultValue={seed?.quantity ?? 1} readOnly={catalog} required /></label>}
          <MacroFields value={seed?.macros} />
        </>}
      </SubmitForm>
    </div>
    {review && <div className="stack"><h3 ref={preview} tabIndex={-1}>Review nutrition</h3><p>{review.name} · {displayAmount(review.quantity)} {review.unit} · {review.meal} · {fullDate(review.date)}</p>
      <Macros value={review.macros} />
      <p>{review.source}</p>
      <SubmitForm label="Save food" onSave={async () => {
        await transact(current => {
          if (original && !sameFoodLog(original, current.meals.find(item => item.id === original.id))) throw new Error('This food changed. Reopen it before saving.');
          if (recipe && !sameRecipe(recipe, current.recipes.find(item => item.id === recipe.id))) throw new Error('This recipe changed. Select it again.');
          return { ...current, meals: original ? current.meals.map(item => item.id === original.id ? review : item) : [...current.meals, review] };
        });
        onDone();
        if (review.date !== date) go('nutrition', { date: review.date });
      }} />
      <Button secondary onClick={() => setReview(undefined)}>Back to entry</Button>
    </div>}
    <Button secondary onClick={onDone}>Cancel</Button>
  </Panel>;
}
