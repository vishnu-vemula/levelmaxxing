import {
  aerobicGuidance, alternativesFor, changeRest, correctWorkoutDate, dateKey, dayForToday, deleteProgram, displayLoad, duplicateProgram, exerciseType, programDaysLogged, trainingSafety, trainingSources,
  emptyTraining, finishWorkout, formatClock, fullDate, makeProgram, parseLoad, parseReps, removeWorkoutLog,
  restRemaining, sameWorkspaceValue, saveProgram, setWorkoutExercise, setWorkoutLog, startWorkout, starterRoutines,
  updatePastSet, workoutShareContent, workoutShareFields, workoutTotals, type WeightUnit, type WorkoutShareField,
} from '@levelmaxing/client-core';
import type { LoggedSet, Program, TrainingData, Workout, WorkoutExercise } from '@levelmaxing/contracts';
import { useEffect, useMemo, useState } from 'react';
import { go, link } from '../../app/navigation.ts';
import { Button, downloadFile, Notice, Page, Panel, SubmitForm, text } from '../../shared/ui.tsx';
import { useWorkspace } from '../workspace/index.tsx';
import { ProgramEditor } from './editor.tsx';

type Transact = (apply: (current: TrainingData) => TrainingData) => Promise<void>;
const id = () => crypto.randomUUID();
const now = () => new Date();
const weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function Training({ view }: { view: string | null }) {
  const section = useWorkspace('training');
  const data = section.value ?? emptyTraining;
  const unit = useWorkspace('profile').value?.units ?? 'kg';
  const [editing, setEditing] = useState<{ draft: Program; original?: Program }>();
  const mode = view === 'history' ? 'history' : view === 'session' ? 'session' : 'plans';
  const blocked = section.status === 'loading' || section.status === 'unavailable';
  const transact: Transact = apply => section.save(apply(data));
  return <Page title="Training" description="Plan your sessions, log sets and revisit your workouts.">
    <nav className="tabs" aria-label="Training views">{[['plans', 'Programs'], ['session', 'Workout'], ['history', 'History']].map(([tab, label]) =>
      <a key={tab} aria-current={mode === tab ? 'page' : undefined} href={link('training', { view: tab })}>{label}</a>)}</nav>
    {blocked ? <Notice error={section.status === 'unavailable'}>{section.status === 'loading' ? 'Opening training…' : 'Training storage is unavailable.'}</Notice> :
      mode === 'session' ? <Session data={data} unit={unit} transact={transact} /> :
      mode === 'history' ? <History data={data} unit={unit} transact={transact} /> :
      editing ? <ProgramEditor key={editing.draft.id} initial={editing.draft} onCancel={() => setEditing(undefined)} onSave={async draft => {
        await transact(current => {
          if (editing.original && !sameWorkspaceValue(editing.original, current.programs.find(item => item.id === draft.id))) {
            throw new Error('This program changed. Reopen it to review the latest version.');
          }
          return saveProgram(current, draft);
        });
        setEditing(undefined);
      }} /> :
      <div className="stack">
        {data.session && <Panel title="Workout in progress"><p>{data.session.name}</p><a className="button" href={link('training', { view: 'session' })}>Resume workout</a></Panel>}
        <div className="split">
          <div className="stack">{data.programs.map(program => <Panel key={program.id} title={program.name}>
            <div className="spread"><span>{program.days.length} training {program.days.length === 1 ? 'day' : 'days'}</span>
              {program.id === data.activeProgramId && <span className="tag">Active program</span>}</div>
            <p>{programDaysLogged(program, data.history, new Date())} of {program.days.length} distinct plan days logged in the last 7 days</p>
            <ul className="plain-list">{program.days.map(day => <li key={day.id}>
              <strong>{day.name}</strong> <span className="muted">{day.weekday === undefined ? 'Flexible' : weekdays[day.weekday]} · {day.exercises.length} exercises</span>
              {!data.session && <SubmitForm className="actions" label={'Start ' + day.name} onSave={async () => {
                await transact(current => startWorkout(current, program.id, day.id, id(), Date.now()));
                go('training', { view: 'session' });
              }} />}
            </li>)}</ul>
            <Button secondary onClick={() => setEditing({ draft: program, original: program })}>Edit program</Button>
            <Button secondary onClick={() => setEditing({ draft: duplicateProgram(program, id) })}>Duplicate program</Button>
            <div className="actions">
              {program.id !== data.activeProgramId && <SubmitForm label="Activate program" onSave={() => transact(current => {
                if (!current.programs.some(item => item.id === program.id)) throw new Error('This program is no longer available.');
                return { ...current, activeProgramId: program.id };
              })} />}
              <details><summary>Remove program</summary><SubmitForm label="Confirm removal" onSave={() => transact(current => {
                if (!sameWorkspaceValue(program, current.programs.find(item => item.id === program.id))) throw new Error('This program changed. Review it first.');
                return deleteProgram(current, program.id);
              })} /></details>
            </div>
          </Panel>)}
          {!data.programs.length && <Panel title="Your programs"><p>Start with a template or build your first program.</p></Panel>}</div>
          <Panel title="Create a program"><div className="stack">
            <Button onClick={() => setEditing({ draft: makeProgram(id) })}>Build a program</Button>
            <p>{trainingSafety}</p>
            {starterRoutines.map(template => <div key={template.name} className="list-row">
              <h3>{template.level} · {template.days.length} days a week</h3>
              <p>{template.equipment}</p><p>{template.guidance}</p>
              <Button secondary onClick={() => setEditing({ draft: makeProgram(id, template) })}>{template.name}</Button>
            </div>)}
            <p>{aerobicGuidance}</p><a href={link('progress')}>Log activity minutes</a>
            <details><summary>Training references</summary><ul>{trainingSources.map(source =>
              <li key={source.url}><a href={source.url} target="_blank" rel="noreferrer">{source.title}</a></li>)}</ul></details>
          </div></Panel>
        </div>
      </div>}
  </Page>;
}

function Session({ data, unit, transact }: { data: TrainingData; unit: WeightUnit; transact: Transact }) {
  const workout = data.session;
  const previous = useMemo(() => {
    const last = new Map<string, { finished: string; sets: LoggedSet[] }>();
    for (const item of data.history) {
      if (!item.finishedAt) continue;
      for (const exercise of item.exercises) {
        const name = exercise.name.trim().toLowerCase();
        const prior = last.get(name);
        if (exercise.logged.length && (!prior || item.finishedAt > prior.finished)) {
          last.set(name, { finished: item.finishedAt, sets: exercise.logged });
        }
      }
    }
    return last;
  }, [data.history]);
  const active = data.programs.find(program => program.id === data.activeProgramId);
  if (!workout) {
    const planned = active && (dayForToday(active, now()) ?? active.days[0]);
    return <Panel title="Start a workout">
      {active && planned ? <><p>{active.name} · {planned.name}</p>
        <SubmitForm label={'Start ' + planned.name} onSave={() => transact(current => startWorkout(current, active.id, planned.id, id(), Date.now()))} /></> :
        <><p>Choose a program to start logging.</p><a className="button" href={link('training', { view: 'plans' })}>Browse programs</a></>}
    </Panel>;
  }
  return <div className="stack">
    <Rest workout={workout} transact={transact} />
    {workout.exercises.map(exercise => {
      const lastSet = previous.get(exercise.name.trim().toLowerCase())?.sets.at(exercise.logged.length);
      return <Panel key={workout.id + exercise.id + exercise.name} title={exercise.name}>
      {exerciseType(exercise.name) && <p>{exerciseType(exercise.name)}</p>}
      <p>{exercise.logged.length} of {exercise.sets} planned sets · {exercise.reps} target reps</p>
      {lastSet && <p>Previous set · {lastSet.reps} reps · {displayLoad(lastSet.grams, unit)} {unit}</p>}
      {exercise.logged.map((set, index) => <details key={set.id}><summary>Set {index + 1} · {set.reps} reps · {displayLoad(set.grams, unit)} {unit}</summary>
        <SetForm unit={unit} previous={set} onSave={next => transact(current => {
          requireSet(current.session, workout.id, exercise.id, set);
          return setWorkoutLog(current, exercise.id, next, Date.now());
        })} />
        <SubmitForm label="Remove set" onSave={() => transact(current => {
          requireSet(current.session, workout.id, exercise.id, set);
          return removeWorkoutLog(current, exercise.id, set.id);
        })} />
      </details>)}
      <SetForm unit={unit} label={'Log ' + exercise.name + ' set'} prescription={exercise} suggestedLoad={lastSet && displayLoad(lastSet.grams, unit)} onSave={next => transact(current => {
        requireExercise(current.session, workout.id, exercise);
        return setWorkoutLog(current, exercise.id, next, Date.now());
      })} />
      {exercise.logged.length === 0 && <details><summary>Swap exercise</summary>
        <SubmitForm label="Swap exercise" onSave={fields => transact(current => {
          requireExercise(current.session, workout.id, exercise);
          return setWorkoutExercise(current, exercise.id, text(fields, 'replacement'));
        })}>
          <label>Replacement<input name="replacement" list={'alternatives-' + exercise.id} maxLength={120} required /></label>
          <datalist id={'alternatives-' + exercise.id}>{alternativesFor(exercise.name).map(name => <option key={name} value={name} />)}</datalist>
        </SubmitForm>
      </details>}
    </Panel>; })}
    <Panel title="Finish session">
      <SubmitForm label="Finish workout" onSave={async () => {
        await transact(current => finishWorkout(current, workout.id, Date.now()));
        go('training', { view: 'history' });
      }} />
      <details><summary>Discard workout</summary><SubmitForm label="Confirm discard" onSave={() => transact(current => {
        if (!sameWorkspaceValue(current.session, workout)) throw new Error('The workout changed. Review it before discarding.');
        return { ...current, session: null };
      })} /></details>
    </Panel>
  </div>;
}

function Rest({ workout, transact }: { workout: Workout; transact: Transact }) {
  const [time, setTime] = useState(Date.now);
  useEffect(() => {
    if (!workout.restEndsAt) return;
    let timer: number | undefined;
    function tick() {
      const now = Date.now();
      setTime(now);
      if (restRemaining(workout.restEndsAt, now) > 0) timer = window.setTimeout(tick, 250);
    }
    tick();
    return () => clearInterval(timer);
  }, [workout.restEndsAt]);
  const seconds = restRemaining(workout.restEndsAt, time);
  return <Panel title={workout.name}><div className="spread"><div><span className="eyebrow">Rest timer</span>
    <p className="timer" role="timer">{formatClock(seconds)}</p></div>
    {seconds > 0 && <div className="actions">{(['extend', 'skip'] as const).map(action =>
      <SubmitForm key={action} label={action === 'extend' ? '+15 seconds' : 'Skip rest'} onSave={() => transact(current => {
        if (current.session?.id !== workout.id) throw new Error('The workout changed.');
        return changeRest(current, Date.now(), action);
      })} />)}</div>}</div></Panel>;
}
function requireExercise(workout: Workout | null, workoutId: string, exercise: WorkoutExercise) {
  if (workout?.id !== workoutId || !workout.exercises.some(item => item.id === exercise.id && item.name === exercise.name)) {
    throw new Error('This exercise changed. Review the current workout.');
  }
}
function requireSet(workout: Workout | undefined | null, workoutId: string, exerciseId: string, set: LoggedSet) {
  const saved = workout?.exercises.find(exercise => exercise.id === exerciseId)?.logged.find(item => item.id === set.id);
  if (workout?.id !== workoutId || !sameWorkspaceValue(set, saved)) throw new Error('This set changed. Review the latest workout.');
}
function SetForm({ unit, previous, prescription, suggestedLoad, label = 'Save set', onSave }: {
  unit: WeightUnit; previous?: LoggedSet; prescription?: WorkoutExercise; suggestedLoad?: number; label?: string; onSave: (set: LoggedSet) => Promise<void>;
}) {
  const [baseline, setBaseline] = useState(previous);
  const changed = !sameWorkspaceValue(baseline, previous);
  return <div className="stack">
    {changed && <Button secondary onClick={() => setBaseline(previous)}>Reload changed set</Button>}
    <SubmitForm key={baseline ? baseline.grams + ':' + baseline.reps + ':' + unit : unit} className="set-form" label={label} disabled={changed}
      onSave={async fields => {
        const next = { id: baseline?.id ?? id(), reps: parseReps(text(fields, 'reps')), grams: parseLoad(text(fields, 'load'), unit) };
        await onSave(next);
        if (baseline) setBaseline(next);
      }}>
      <label>Reps<input name="reps" type="number" min="1" max="1000" defaultValue={baseline?.reps ?? prescription?.reps ?? 8} required /></label>
      <label>Load ({unit})<input name="load" inputMode="decimal" defaultValue={baseline ? displayLoad(baseline.grams, unit) : suggestedLoad ?? 0} required /></label>
    </SubmitForm>
  </div>;
}
function History({ data, unit, transact }: { data: TrainingData; unit: WeightUnit; transact: Transact }) {
  const [limit, setLimit] = useState(15);
  const history = useMemo(() => [...data.history].sort((left, right) => (right.finishedAt ?? '').localeCompare(left.finishedAt ?? '')), [data.history]);
  return <div className="stack">
    <div className="spread"><h2>Completed workouts</h2><a className="button secondary" href={link('archive', { kind: 'workouts' })}>Open workout archive</a></div>
    {!history.length && <Panel><p>Finished workouts will appear here.</p></Panel>}
    {history.slice(0, limit).map(workout => <WorkoutRecap key={workout.id} workout={workout} unit={unit} transact={transact} />)}
    {history.length > limit && <Button secondary onClick={() => setLimit(limit + 15)}>Show more workouts</Button>}
  </div>;
}
const shareLabels = { name: 'Workout name', date: 'Date', duration: 'Duration', sets: 'Logged sets', volume: 'Training volume' };
function WorkoutRecap({ workout, unit, transact }: { workout: Workout; unit: WeightUnit; transact: Transact }) {
  const totals = workoutTotals(workout, Date.now());
  const date = dateKey(new Date(workout.finishedAt ?? workout.startedAt));
  const [baselineFinish, setBaselineFinish] = useState(workout.finishedAt);
  const [fields, setFields] = useState<WorkoutShareField[]>([]);
  const details = { name: workout.name, date: fullDate(date), duration: 'Duration ' + formatClock(totals.seconds), sets: totals.sets + ' logged sets',
    volume: 'Volume ' + displayLoad(totals.volume, unit) + ' ' + unit };
  const share = workoutShareContent(details, new Set(fields));
  return <Panel title={workout.name}>
    <p>{details.date} · {details.sets} · {formatClock(totals.seconds)}</p>
    <details><summary>Review and edit workout</summary>
      {baselineFinish !== workout.finishedAt && <Button secondary onClick={() => setBaselineFinish(workout.finishedAt)}>Reload changed date</Button>}
      <SubmitForm key={baselineFinish} label="Save workout date" disabled={baselineFinish !== workout.finishedAt || !baselineFinish}
        onSave={async form => {
          const nextDate = text(form, 'date');
          let finish = baselineFinish;
          await transact(current => {
            const next = correctWorkoutDate(current, workout.id, baselineFinish!, nextDate, now());
            finish = next.history.find(item => item.id === workout.id)?.finishedAt ?? null;
            return next;
          });
          setBaselineFinish(finish);
        }}><label>Workout date<input name="date" type="date" defaultValue={date} max={dateKey()} required /></label></SubmitForm>
      {workout.exercises.map(exercise => <div key={exercise.id} className="stack"><h3>{exercise.name}</h3>
        {exercise.logged.map((set, index) => <details key={set.id}><summary>Set {index + 1} · {set.reps} reps</summary>
          <SetForm unit={unit} previous={set} onSave={next => transact(current => {
            requireSet(current.history.find(item => item.id === workout.id), workout.id, exercise.id, set);
            return updatePastSet(current, workout.id, exercise.id, next);
          })} />
        </details>)}</div>)}
    </details>
    <details><summary>Remove completed workout</summary>
      <p>Remove this workout from your active history.</p>
      <SubmitForm label="Confirm workout removal" onSave={() => transact(current => {
        if (!sameWorkspaceValue(workout, current.history.find(item => item.id === workout.id))) throw new Error('This workout changed. Review it before removing.');
        return { ...current, history: current.history.filter(item => item.id !== workout.id) };
      })} />
    </details>
    <details><summary>Share recap</summary>
      <fieldset className="choices"><legend>Choose fields to share</legend>{workoutShareFields.map(field => <label key={field}>
        <input type="checkbox" checked={fields.includes(field)} onChange={event => setFields(event.target.checked ? [...fields, field] : fields.filter(item => item !== field))} />{shareLabels[field]}
      </label>)}</fieldset>
      {share && <><pre>{share.message}</pre><Button secondary onClick={() => downloadFile(share.message, 'workout-recap.txt', 'text/plain')}>Download selected recap</Button></>}
    </details>
  </Panel>;
}
