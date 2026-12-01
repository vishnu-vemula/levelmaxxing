import { activityTypes, dateKey, emptyJournal, formatWeight, fullDate, parseDisplayedWeight, selectedDate, type Entry } from '@levelmaxing/client-core';
import { useState } from 'react';
import { link } from '../../app/navigation.ts';
import { Button, Notice, Page, Panel, SubmitForm, text } from '../../shared/ui.tsx';
import { useWorkspace } from '../workspace/index.tsx';
import { useProgress } from './context.tsx';
import { ActivitySummary, TrainingSummary } from './Summaries.tsx';

function WeightTrend({ entries, unit }: { entries: Entry[]; unit: 'kg' | 'lb' }) {
  const data = entries.filter(entry => entry.state === 'confirmed').reverse();
  if (data.length < 2) return <p>Record two synced weights to see a trend.</p>;
  const first = data[0];
  const last = data.at(-1)!;
  const minimum = Math.min(...data.map(item => item.grams));
  const maximum = Math.max(...data.map(item => item.grams));
  const time = (day: string) => Date.parse(day + 'T00:00:00Z');
  const span = time(last.measuredOn) - time(first.measuredOn);
  const points = data.map((item, index) => {
    const x = 10 + (span ? (time(item.measuredOn) - time(first.measuredOn)) / span : index / (data.length - 1)) * 380;
    const y = maximum === minimum ? 64 : 112 - (item.grams - minimum) / (maximum - minimum) * 96;
    return x + ',' + y;
  });
  return <>
    <div className="spread"><strong>{formatWeight(last.grams, unit)}</strong><span className="muted">{data.length} synced entries</span></div>
    <svg className="weight-chart" viewBox="0 0 400 128" role="img" aria-label={'Weight trend from ' + formatWeight(first.grams, unit) + ' to ' + formatWeight(last.grams, unit)}>
      <path className="chart-grid" d="M10 16H390M10 64H390M10 112H390" />
      <polyline className="chart-line" points={points.join(' ')} />
      {points.map((point, index) => {
        const [cx, cy] = point.split(',');
        return <circle key={data[index].id} cx={cx} cy={cy} r="3.5" />;
      })}
    </svg>
    <div className="spread"><small>{first.measuredOn}</small><small>{last.measuredOn}</small></div>
  </>;
}

export function Progress() {
  const progress = useProgress();
  const profile = useWorkspace('profile').value;
  const journal = useWorkspace('journal');
  const training = useWorkspace('training').value;
  const value = journal.value ?? emptyJournal;
  const unit = profile?.units ?? 'kg';
  const [historyLimit, setHistoryLimit] = useState(20);
  const [activityLimit, setActivityLimit] = useState(20);
  const latest = progress.entries.find(entry => entry.state === 'confirmed');
  return <Page title="Progress" description="Track your weight and activity over time."
    actions={<div className="actions"><a className="button secondary" href={link('training', { view: 'history' })}>Workout history</a>
      <a className="button secondary" href={link('check-in')}>Check-in history</a></div>}>
    <div className="split">
      <div className="stack">
        <Panel title="Weight trend"><WeightTrend entries={progress.entries} unit={unit} /></Panel>
        <Panel title="Recent weigh-ins">
          {!progress.entries.length && <p>No weight entries yet.</p>}
          {progress.entries.slice(0, historyLimit).map(entry => <div key={entry.id} className="list-row">
            <div className="spread"><span>{fullDate(entry.measuredOn)}</span>
              <div><strong>{formatWeight(entry.grams, unit)}</strong> {entry.state !== 'confirmed' && <span className="tag">
                {entry.state === 'pending' ? 'Waiting to sync' : 'Review needed'}</span>}</div></div>
            {entry.state === 'review' && <details><summary>Review this browser entry</summary>
              <p>Compare it with your synced history before logging it again. Dismissing removes this browser’s review copy.</p>
              <SubmitForm label="Dismiss review entry" onSave={() => progress.discard(entry.id)} />
            </details>}
          </div>)}
          {progress.entries.length > historyLimit && <Button secondary onClick={() => setHistoryLimit(historyLimit + 20)}>Show more weigh-ins</Button>}
        </Panel>
        <ActivitySummary items={value.activities} />
        <Panel title="Activity history">
          {!value.activities.length && <p>Log a walk, run or another activity to begin.</p>}
          {value.activities.slice(0, activityLimit).map(item => <div className="list-row spread" key={item.id}>
            <div><strong>{item.name}</strong><p>{fullDate(item.date)}</p></div><span>{item.minutes} min</span></div>)}
          {value.activities.length > activityLimit && <Button secondary onClick={() => setActivityLimit(activityLimit + 20)}>Show more activities</Button>}
        </Panel>
      </div>
      <div className="stack">
        <Panel title="Log a weigh-in">
          {latest && <p>Latest synced · {formatWeight(latest.grams, unit)}</p>}
          {progress.status === 'offline' && <Notice>Weight sync is waiting for a connection. Entries can still be saved here.</Notice>}
          {progress.status === 'signin' && <Notice error>Sign in again to sync entries saved on this browser.</Notice>}
          {progress.status === 'repair' && <details><summary>Reconnect weight sync</summary>
            <p>Reload confirmed weight from your account and move unsettled browser entries to review.</p>
            <SubmitForm label="Reconnect sync" onSave={progress.repair} />
          </details>}
          {progress.status === 'unavailable' && <Notice error>Weight storage is unavailable. Reload this page to retry.</Notice>}
          <SubmitForm key={unit} label="Save weight" disabled={progress.status === 'loading' || progress.status === 'unavailable'} onSave={async data => {
            const measurement = parseDisplayedWeight(text(data, 'weight'), text(data, 'date'), unit);
            if (!measurement) throw new Error('Enter a date and a weight within the supported range.');
            await progress.record(measurement);
          }}>
            <label>Date<input name="date" type="date" defaultValue={dateKey()} required /></label>
            <label>Weight ({unit})<input name="weight" inputMode="decimal" maxLength={8} required /></label>
          </SubmitForm>
          <Button secondary onClick={progress.retry}>Sync weights</Button>
        </Panel>
        <Panel title="Log an activity">
          <SubmitForm label="Save activity" disabled={journal.status === 'loading' || journal.status === 'unavailable'} onSave={data => {
            const name = text(data, 'name');
            const date = selectedDate(text(data, 'date'), '');
            const minutes = Number(text(data, 'minutes'));
            if (!name || !date || !Number.isInteger(minutes) || minutes < 1 || minutes > 1440) throw new Error('Enter an activity, date and duration from 1 to 1,440 minutes.');
            return journal.save({ ...value, activities: [{ id: crypto.randomUUID(), name, date, minutes }, ...value.activities] });
          }}>
            <label>Activity name<input list="activity-types" name="name" maxLength={120} placeholder="Choose or type an activity" required /></label>
            <datalist id="activity-types">{activityTypes.flatMap(group => group.examples.map(name =>
              <option key={name} value={name}>{group.type}</option>))}</datalist>
            <div className="fields"><label>Date<input name="date" type="date" defaultValue={dateKey()} required /></label>
              <label>Minutes<input name="minutes" type="number" min="1" max="1440" required /></label></div>
          </SubmitForm>
        </Panel>
        <TrainingSummary history={training?.history ?? []} unit={unit} />
      </div>
    </div>
  </Page>;
}
