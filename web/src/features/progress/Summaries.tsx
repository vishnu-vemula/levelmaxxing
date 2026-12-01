import { activitySummary, dateKey, formatWeight, fromDateKey, fullDate, shiftDate, trainingSummary } from '@levelmaxing/client-core';
import type { Activity, Workout } from '@levelmaxing/contracts';
import { useMemo } from 'react';
import { link } from '../../app/navigation.ts';
import { Panel } from '../../shared/ui.tsx';

export function TrainingSummary({ history, unit }: { history: readonly Workout[]; unit: 'kg' | 'lb' }) {
  const today = dateKey();
  const first = shiftDate(today, -27);
  const result = useMemo(() => trainingSummary(history, first, today), [history, first, today]);
  return <Panel title="Training · Last 28 days">
    <div className="spread"><strong>{result.sessions} sessions</strong><span>{result.sets} sets · {result.byDay.size} training days</span></div>
    <h3>Highest loads logged</h3>
    {result.top.length ? <ul className="plain-list">{result.top.map(item => <li key={item.name}>
      {item.name} · {formatWeight(item.grams, unit)} × {item.reps}
    </li>)}</ul> : <p>Log a loaded set to see your recent strength history.</p>}
    <a className="button secondary" href={link('training', { view: 'history' })}>View workouts</a>
  </Panel>;
}

export function ActivitySummary({ items }: { items: readonly Activity[] }) {
  const today = dateKey();
  const days = useMemo(() => Array.from({ length: 7 }, (_, index) => shiftDate(today, index - 6)), [today]);
  const result = useMemo(() => activitySummary(items, days), [items, days]);
  return <Panel title="Activity · Last 7 days">
    <strong>{result.minutes.toLocaleString()} min</strong>
    {result.byType.size > 0 && <ul className="plain-list">{[...result.byType].map(([type, minutes]) =>
      <li key={type}>{type} · {minutes} min</li>)}</ul>}
    <div className="calendar activity-metrics">
      {days.map(day => <div key={day} className="calendar-date" aria-label={fullDate(day) + ', ' + result.byDate.get(day) + ' minutes'}>
        <small>{fromDateKey(day).toLocaleDateString(undefined, { weekday: 'short' })}</small>{result.byDate.get(day)}<small>min</small>
      </div>)}
    </div>
  </Panel>;
}
