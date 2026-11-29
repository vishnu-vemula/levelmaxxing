import { displayAmount, macroForm, macroKeys, macroLabels, readMacros, sameMacroForm, type MacroForm } from '@levelmaxing/client-core';
import type { MacroAmount, NutritionData } from '@levelmaxing/contracts';
import { text } from '../../shared/ui.tsx';

export const emptyNutrition: NutritionData = { meals: [], recipes: [], groceries: [] };
export const createId = () => crypto.randomUUID();

export function MacroFields({ value, prefix = '' }: { value?: MacroAmount; prefix?: string }) {
  const form = macroForm(value);
  return <div className="fields macros-input">{macroKeys.map(key => <label key={key}>{macroLabels[key]} ({key === 'calories' ? 'energy' : 'g'})
    <input name={prefix + key} defaultValue={form[key]} inputMode="decimal" maxLength={32} required /></label>)}</div>;
}
export function readMacroFields(data: FormData, prefix = '', original?: MacroAmount) {
  const form = Object.fromEntries(macroKeys.map(key => [key, text(data, prefix + key)])) as MacroForm;
  const macros = original && sameMacroForm(form, macroForm(original)) ? original : readMacros(form);
  if (!macros) throw new Error('Enter a valid amount for energy, protein, carbs and fat.');
  return macros;
}
export function Macros({ value }: { value: MacroAmount }) {
  return <dl className="macro-board">{macroKeys.map(key => <div key={key}><dt>{macroLabels[key]}</dt>
    <dd>{displayAmount(value[key])} <small>{key === 'calories' ? 'kcal' : 'g'}</small></dd></div>)}</dl>;
}
