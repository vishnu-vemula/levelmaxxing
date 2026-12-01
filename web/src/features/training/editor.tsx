import { alternativesFor, exerciseType, makeDay, makeExercise, MAX_DAYS, MAX_EXERCISES } from '@levelmaxing/client-core';
import type { PlanExercise, Program, TrainingDay } from '@levelmaxing/contracts';
import { useState } from 'react';
import { Button, Panel, SubmitForm } from '../../shared/ui.tsx';

const id = () => crypto.randomUUID();
const weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
function move<T>(items: T[], index: number, by: -1 | 1): T[] {
  const next = [...items];
  [next[index], next[index + by]] = [next[index + by], next[index]];
  return next;
}

export function ProgramEditor({ initial, onCancel, onSave }: {
  initial: Program; onCancel: () => void; onSave: (draft: Program) => Promise<void>;
}) {
  const [draft, setDraft] = useState(initial);
  const [activeDay, setActiveDay] = useState(initial.days[0]?.id);
  function patchDay(dayId: string, update: (day: TrainingDay) => TrainingDay) {
    setDraft(current => ({ ...current, days: current.days.map(day => day.id === dayId ? update(day) : day) }));
  }
  function patchExercise(dayId: string, exerciseId: string, update: Partial<PlanExercise>) {
    patchDay(dayId, day => ({ ...day, exercises: day.exercises.map(exercise => exercise.id === exerciseId ? { ...exercise, ...update } : exercise) }));
  }
  const day = draft.days.find(item => item.id === activeDay);
  const dayIndex = draft.days.findIndex(item => item.id === activeDay);
  return <Panel focusTitle title={initial.name ? 'Edit ' + initial.name : 'Build a program'}>
    <SubmitForm label="Save program" onSave={() => onSave(draft)}>
      <label>Program name<input value={draft.name} maxLength={120} onChange={event => setDraft({ ...draft, name: event.target.value })} required /></label>
      <div className="actions">{draft.days.map((item, index) =>
        <Button key={item.id} secondary={item.id !== activeDay} aria-pressed={item.id === activeDay} onClick={() => setActiveDay(item.id)}>{item.name || 'Day ' + (index + 1)}</Button>)}
        <Button secondary disabled={draft.days.length >= MAX_DAYS} onClick={() => {
          const next = makeDay(id, draft.days.length + 1);
          setDraft({ ...draft, days: [...draft.days, next] }); setActiveDay(next.id);
        }}>+ Add training day</Button></div>
      {day && <div className="stack">
        <div className="fields"><label>Day name<input value={day.name} maxLength={120} onChange={event => patchDay(day.id, item => ({ ...item, name: event.target.value }))} required /></label>
          <label>Scheduled weekday<select value={day.weekday ?? ''} onChange={event => {
            const { value } = event.target;
            patchDay(day.id, item => ({ ...item, weekday: value === '' ? undefined : Number(value) }));
          }}><option value="">Flexible</option>{weekdays.map((name, index) => <option key={name} value={index}>{name}</option>)}</select></label></div>
        {day.exercises.map((exercise, index) => <fieldset key={exercise.id} className="editor-row stack">
          <legend>{'Exercise ' + (index + 1)}</legend>
          {exerciseType(exercise.name) && <small>{exerciseType(exercise.name)}</small>}
          <label>Exercise name<input list={'plan-alternatives-' + exercise.id} value={exercise.name} maxLength={120} onChange={event => patchExercise(day.id, exercise.id, { name: event.target.value })} required /></label>
          <datalist id={'plan-alternatives-' + exercise.id}>{alternativesFor(exercise.name).map(name => <option key={name} value={name} />)}</datalist>
          <div className="fields three">{([['sets', 'Sets', 1, 100], ['reps', 'Reps', 1, 1000], ['restSeconds', 'Rest seconds', 0, 3600]] as const)
            .map(([field, label, min, max]) => <label key={field}>{label}<input type="number" min={min} max={max} value={exercise[field]}
              onChange={event => patchExercise(day.id, exercise.id, { [field]: Number(event.target.value) })} required /></label>)}</div>
          <div className="actions">
            <Button secondary disabled={index === 0} onClick={() => patchDay(day.id, item => ({ ...item, exercises: move(item.exercises, index, -1) }))}>Move up</Button>
            <Button secondary disabled={index === day.exercises.length - 1} onClick={() => patchDay(day.id, item => ({ ...item, exercises: move(item.exercises, index, 1) }))}>Move down</Button>
            <Button secondary disabled={day.exercises.length <= 1} onClick={() => patchDay(day.id, item => ({ ...item, exercises: item.exercises.filter(row => row.id !== exercise.id) }))}>Remove exercise</Button>
          </div>
        </fieldset>)}
        <div className="actions">
          <Button secondary disabled={day.exercises.length >= MAX_EXERCISES} onClick={() => patchDay(day.id, item => ({ ...item, exercises: [...item.exercises, makeExercise(id)] }))}>+ Add exercise</Button>
          <Button secondary disabled={dayIndex < 1} onClick={() => setDraft({ ...draft, days: move(draft.days, dayIndex, -1) })}>Move day earlier</Button>
          <Button secondary disabled={dayIndex === draft.days.length - 1} onClick={() => setDraft({ ...draft, days: move(draft.days, dayIndex, 1) })}>Move day later</Button>
          <Button secondary disabled={draft.days.length <= 1} onClick={() => {
            const days = draft.days.filter(item => item.id !== day.id);
            setDraft({ ...draft, days }); setActiveDay(days[0]?.id);
          }}>Remove this day</Button>
        </div>
      </div>}
      <Button secondary onClick={onCancel}>Cancel</Button>
    </SubmitForm>
  </Panel>;
}
