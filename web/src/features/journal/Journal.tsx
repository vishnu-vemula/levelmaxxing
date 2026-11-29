import { coachSummary, emptyJournal, fullDate, sameWorkspaceValue, selectedDate, updateCheckIn } from '@levelmaxing/client-core';
import type { CheckIn as CheckInValue } from '@levelmaxing/contracts';
import { useMemo, useState } from 'react';
import { go, link } from '../../app/navigation.ts';
import { Button, Notice, Page, Panel, SubmitForm, text } from '../../shared/ui.tsx';
import { useWorkspace } from '../workspace/index.tsx';

export function CheckIn({ day }: { day: string | null }) {
  const date = selectedDate(day);
  const section = useWorkspace('journal');
  const journal = section.value ?? emptyJournal;
  const [limit, setLimit] = useState(15);
  const history = useMemo(() => [...journal.checkIns].sort((left, right) => right.date.localeCompare(left.date)), [journal.checkIns]);
  const entry = journal.checkIns.find(item => item.date === date);
  return <Page title="Check-ins" description="A record of how you slept, felt and recovered.">
    <div className="split">
      <Panel title={fullDate(date)}>
        <label>Check-in date<input type="date" value={date} onChange={event => {
          const next = selectedDate(event.target.value, '');
          if (next) go('check-in', { date: next });
        }} /></label>
        <CheckInForm key={date} entry={entry} disabled={section.status === 'loading' || section.status === 'unavailable'} save={async next => {
          await section.save(updateCheckIn(journal, next));
        }} date={date} />
      </Panel>
      <Panel title="Past check-ins">
        {!history.length && <p>Your dated check-ins will appear here.</p>}
        {history.slice(0, limit).map(item => <a className="list-row history-link" key={item.id} href={link('check-in', { date: item.date })}>
          <strong>{fullDate(item.date)}</strong><span>{item.sleep} h sleep · Energy {item.energy}/5 · Appetite {item.hunger}/5</span>
        </a>)}
        {history.length > limit && <Button secondary onClick={() => setLimit(limit + 15)}>Show more check-ins</Button>}
      </Panel>
    </div>
  </Page>;
}
function CheckInForm({ entry, save, date, disabled }: { entry?: CheckInValue; save: (next: CheckInValue) => Promise<void>; date: string; disabled: boolean }) {
  const [baseline, setBaseline] = useState(entry);
  const [revision, setRevision] = useState(0);
  const changed = !sameWorkspaceValue(baseline, entry);
  return <>
    {changed && <Notice error>This check-in changed on another device. <Button secondary onClick={() => {
      setBaseline(entry); setRevision(value => value + 1);
    }}>Reload check-in</Button></Notice>}
    <SubmitForm key={revision} label="Save check-in" disabled={disabled || changed} onSave={async data => {
      const next = { id: baseline?.id ?? crypto.randomUUID(), date, hunger: Number(text(data, 'hunger')), energy: Number(text(data, 'energy')),
        sleep: Number(text(data, 'sleep')), note: text(data, 'note') };
      await save(next);
      setBaseline(next);
    }}>
      <div className="fields"><label>Sleep (hours)<input type="number" name="sleep" min="0" max="24" step="any" defaultValue={baseline?.sleep ?? 7} required /></label>
        {([['energy', 'Energy'], ['hunger', 'Appetite']] as const).map(([key, label]) => <label key={key}>{label}<select name={key} defaultValue={baseline?.[key] ?? 3}>
          {[1, 2, 3, 4, 5].map(level => <option key={level} value={level}>{level === 1 ? '1 · Low' : level === 5 ? '5 · High' : level}</option>)}
        </select></label>)}</div>
      <label>Notes (optional)<textarea name="note" rows={4} maxLength={2000} defaultValue={baseline?.note} /></label>
    </SubmitForm>
  </>;
}
export function Coach() {
  const date = selectedDate(undefined);
  const training = useWorkspace('training').value;
  const meals = useWorkspace('nutrition').value?.meals ?? [];
  const journal = useWorkspace('journal').value ?? emptyJournal;
  const review = coachSummary({ date, meals, training, journal });
  return <Page title="Daily review" description={fullDate(date)}>
    <div className="overview review-grid">
      <Panel title="Training"><p>{review.training}</p><a className="button secondary" href={link('training')}>Open training</a></Panel>
      <Panel title="Nutrition"><p>{review.food}</p><a className="button secondary" href={link('nutrition')}>Open nutrition</a></Panel>
      <Panel title="Recovery"><p>{review.recovery}</p><a className="button secondary" href={link('check-in')}>Open check-in</a></Panel>
    </div>
  </Page>;
}
