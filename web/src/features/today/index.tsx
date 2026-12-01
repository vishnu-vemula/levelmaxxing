import { calendarDates, calendarLogDays, dateKey, dayForToday, formatWeight, fromDateKey, fullDate, moveCalendar, selectedDate, sumMacros, type CalendarPeriod } from '@levelmaxing/client-core';
import { useMemo, useState } from 'react';
import { link } from '../../app/navigation.ts';
import { Button, Page, Panel } from '../../shared/ui.tsx';
import { useProgress } from '../progress/index.ts';
import { useWorkspace } from '../workspace/index.tsx';

export function Today({ day }: { day: string | null }) {
  const date = selectedDate(day);
  const today = dateKey();
  const [period, setPeriod] = useState<CalendarPeriod>('week');
  const profile = useWorkspace('profile').value;
  const training = useWorkspace('training').value;
  const { value: nutrition, status: nutritionStatus } = useWorkspace('nutrition');
  const diaryStatus = nutritionStatus === 'unavailable' || (!nutrition && nutritionStatus === 'offline')
    ? 'Diary unavailable' : !nutrition && (nutritionStatus === 'loading' || nutritionStatus === 'syncing') ? 'Opening diary' : undefined;
  const journal = useWorkspace('journal').value;
  const { entries } = useProgress();
  const counts = useMemo(() => calendarLogDays({ training, nutrition, journal, weights: entries }), [training, nutrition, journal, entries]);
  const active = training?.programs.find(program => program.id === training.activeProgramId);
  const planned = active && dayForToday(active, fromDateKey(date));
  const actual = counts.get(date);
  const macros = sumMacros((nutrition?.meals ?? []).filter(food => food.date === date).map(food => food.macros));
  const weight = entries.find(entry => entry.measuredOn === date && entry.state !== 'review');
  const calendar = calendarDates(date, period);
  return <Page title={date === today ? 'Today' : 'Your day'} description={fullDate(date)}
    actions={<a className="button" href={link('nutrition', { date })}>+ Log food</a>}>
    <section className="training-hero">
      <div><span className="eyebrow">{date === today ? 'Training' : 'Training schedule'}</span>
        <h2>{training?.session ? 'Workout in progress' : planned?.name ?? 'Ready to train?'}</h2>
        <p>{training?.session?.name ?? active?.name ?? 'Choose a training plan to get started.'}</p>
        <a className="button" href={link('training', { view: training?.session ? 'session' : 'plans' })}>
          {training?.session ? 'Resume workout' : active ? 'Open training' : 'Choose a plan'} <span aria-hidden="true">↗</span>
        </a>
      </div>
    </section>
    <div className="overview">
      <a className="metric" href={link('nutrition', { date })}><span>Nutrition</span>{diaryStatus
        ? <strong>{diaryStatus}</strong>
        : <><strong>{Math.round(macros.calories).toLocaleString()} <small>kcal</small></strong><span>{profile?.calories ? 'of ' + profile.calories.toLocaleString() + ' kcal target' : (actual?.food ?? 0) + ' food entries'}</span></>}</a>
      <a className="metric" href={link('progress')}><span>Body weight</span><strong>{weight ? formatWeight(weight.grams, profile?.units) : '—'}</strong><span>{weight ? weight.state === 'pending' ? 'Waiting to sync' : 'Recorded on this day' : 'Log a weigh-in'}</span></a>
      <a className="metric" href={link('check-in', { date })}><span>Check-in</span><strong>{actual?.checkIns ? 'Logged' : 'Open'}</strong><span>Sleep, energy and appetite</span></a>
    </div>
    <Panel title="Calendar">
      <div className="spread calendar-toolbar">
        <div className="actions"><a className="button secondary" aria-label={'Previous ' + period} href={link('today', { date: moveCalendar(date, period, -1) })}>←</a>
          <strong>{fromDateKey(date).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</strong>
          <a className="button secondary" aria-label={'Next ' + period} href={link('today', { date: moveCalendar(date, period, 1) })}>→</a></div>
        <div className="actions"><a className="button secondary" href={link('today')}>Today</a>
          <Button secondary aria-pressed={period === 'month'} onClick={() => setPeriod(period === 'week' ? 'month' : 'week')}>{period === 'week' ? 'Month view' : 'Week view'}</Button></div>
      </div>
      <div className="calendar">
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(name => <span className="calendar-day-name" key={name}>{name}</span>)}
        {calendar.map((item, index) => {
          const details = counts.get(item);
          const total = details ? details.food + details.checkIns + details.weights + details.workouts : 0;
          return <a key={item} href={link('today', { date: item })} className="calendar-date" aria-current={item === date ? 'date' : undefined}
            style={index === 0 && period === 'month' ? { gridColumnStart: (fromDateKey(item).getDay() + 6) % 7 + 1 } : undefined}
            aria-label={fullDate(item) + (total ? ', ' + total + ' logged entries' : '')}>
            {fromDateKey(item).getDate()}{total > 0 && <i aria-hidden="true" />}
          </a>;
        })}
      </div>
      <div className="actions"><a className="button secondary" href={link('nutrition', { date })}>Open food diary</a>
        <a className="button secondary" href={link('check-in', { date })}>Open check-ins</a></div>
    </Panel>
  </Page>;
}
