import { emptyProfile, onboardingError, onboardingStep, profileAfterStep, profileFields, type ResolutionChoice } from '@levelmaxing/client-core';
import { workspaceSections, type ProfileData, type WorkspaceSection } from '@levelmaxing/contracts';
import { useEffect, useRef, useState } from 'react';
import { link } from '../../app/navigation.ts';
import { applyTheme, readTheme } from '../../shared/theme.ts';
import { Button, list, Notice, Page, Panel, SubmitForm, text } from '../../shared/ui.tsx';
import { useProgress } from '../progress/index.ts';
import { useWorkspace } from '../workspace/index.tsx';

const goals = ['Build muscle', 'Lose fat', 'Recomposition', 'Get stronger'];
const experience = ['Beginner', 'Intermediate', 'Advanced'];
const equipment = ['Bodyweight', 'Dumbbells', 'Barbell', 'Bench', 'Cable machine', 'Machines', 'Resistance bands', 'Pull-up bar'];
const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const muscles = ['Chest', 'Back', 'Shoulders', 'Arms', 'Quads', 'Hamstrings', 'Glutes', 'Calves', 'Core'];
const headings = ['What are you working toward?', 'How will you train?', 'Which muscles matter most?', 'Set a starting target'];

function CheckboxGroup({ label, name, options, selected }: { label: string; name: string; options: string[]; selected: string[] }) {
  return <fieldset className="choices"><legend>{label}</legend>
    {[...new Set([...options, ...selected])].map(option => <label key={option}>
      <input type="checkbox" name={name} value={option} defaultChecked={selected.includes(option)} />{option}
    </label>)}
  </fieldset>;
}
function Select({ label, name, options, value }: { label: string; name: string; options: string[]; value: string }) {
  return <label>{label}<select name={name} required defaultValue={value}>
    <option value="" disabled>Choose {label.toLowerCase()}</option>
    {[...new Set([...options, ...(value ? [value] : [])])].map(option => <option key={option}>{option}</option>)}
  </select></label>;
}
function Basics({ profile }: { profile: ProfileData }) {
  return <><label>Name<input name="name" defaultValue={profile.name} maxLength={120} required /></label>
    <div className="fields"><Select label="Goal" name="goal" options={goals} value={profile.goal} />
      <Select label="Experience" name="experience" options={experience} value={profile.experience} /></div></>;
}
function Schedule({ profile }: { profile: ProfileData }) {
  return <><CheckboxGroup label="Equipment" name="equipment" options={equipment} selected={profile.equipment} />
    <CheckboxGroup label="Training days" name="weekdays" options={weekdays} selected={profile.weekdays} />
    <label>Minutes per session<input name="minutes" type="number" min="1" max="600" defaultValue={profile.minutes || 45} required /></label></>;
}
function Preferences({ profile }: { profile: ProfileData }) {
  return <div className="fields"><label>Daily calorie target (optional)<input name="calories" type="number" min="1" max="20000" defaultValue={profile.calories ?? ''} /></label>
    <label>Weight unit<select name="units" defaultValue={profile.units}><option value="kg">Kilograms</option><option value="lb">Pounds</option></select></label></div>;
}
function readBasics(data: FormData) { return { name: text(data, 'name'), goal: text(data, 'goal'), experience: text(data, 'experience') }; }
function readSchedule(data: FormData) { return { equipment: list(data, 'equipment'), weekdays: list(data, 'weekdays'), minutes: Number(text(data, 'minutes')) }; }

export function Profile() {
  const section = useWorkspace('profile');
  const original = section.value ?? emptyProfile;
  const [step, setStep] = useState(() => onboardingStep(original));
  const [baseline, setBaseline] = useState(original);
  const [revision, setRevision] = useState(0);
  const outdated = profileFields(baseline) !== profileFields(original);
  return <div className="stack">
    <p className="eyebrow">Account setup · {step + 1} of 4</p>
    <progress max={4} value={step + 1} aria-label="Setup progress" />
    <h1>{headings[step]}</h1>
    {outdated && <Notice error>Your profile changed on another device. <Button secondary onClick={() => {
      setBaseline(original); setStep(onboardingStep(original)); setRevision(value => value + 1);
    }}>Reload profile</Button></Notice>}
    <SubmitForm key={step + ':' + revision} label={step === 3 ? 'Finish setup' : 'Continue'} disabled={outdated}
      onSave={async data => {
        const patch = step === 0 ? readBasics(data) : step === 1 ? readSchedule(data) :
          step === 2 ? { muscles: list(data, 'muscles') } : {};
        const form = { ...original, ...patch };
        const calories = text(data, 'calories');
        const error = onboardingError(step, form, calories);
        if (error) throw new Error(error);
        const next = profileAfterStep(original, form, step, calories);
        if (!next) throw new Error('The setup changed on another device.');
        if (step === 3) next.units = text(data, 'units') === 'lb' ? 'lb' : 'kg';
        await section.save(next, { requireNoConflict: true });
        setBaseline(next);
        if (step < 3) setStep(step + 1);
      }}>
      {step === 0 && <Basics profile={baseline} />}
      {step === 1 && <Schedule profile={baseline} />}
      {step === 2 && <CheckboxGroup label="Muscle priorities (optional)" name="muscles" options={muscles} selected={baseline.muscles} />}
      {step === 3 && <Preferences profile={baseline} />}
    </SubmitForm>
    {step > 0 && <Button secondary onClick={() => setStep(step - 1)}>Back</Button>}
  </div>;
}
const labels: Record<WorkspaceSection, string> = { profile: 'Profile', training: 'Training', nutrition: 'Nutrition', journal: 'Journal' };
function SyncRow({ section }: { section: WorkspaceSection }) {
  const row = useWorkspace(section);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [choice, setChoice] = useState<'local' | 'remote'>();
  const confirmation = useRef<HTMLDivElement>(null);
  const choices = useRef<HTMLDivElement>(null);
  const restoreFocus = useRef<'local' | 'remote'>(undefined);
  useEffect(() => {
    if (choice) confirmation.current?.focus();
    else if (restoreFocus.current) {
      choices.current?.querySelector<HTMLButtonElement>('[data-sync-choice="' + restoreFocus.current + '"]')?.focus();
      restoreFocus.current = undefined;
    }
  }, [choice]);
  const status = { saved: 'Synced', syncing: 'Syncing', offline: 'Waiting for connection', conflict: 'Conflict',
    unavailable: 'Browser storage unavailable', loading: 'Opening storage' }[row.status];
  async function resolve(choice: ResolutionChoice) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await row.resolve(choice);
      setChoice(undefined);
    }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not resolve this section.'); }
    finally { setBusy(false); }
  }
  return <div className="list-row stack">
    <div className="spread"><strong>{labels[section]}</strong><span className="muted">{status}{row.pending ? ' · changes queued' : ''}</span></div>
    {row.status === 'conflict' && <>
      <p>Your changes overlap with a version from another device. Choose the version to keep.</p>
      {choice ? <div className="stack" role="group" tabIndex={-1} ref={confirmation} aria-label={labels[section] + ' sync confirmation'}>
        <p>{choice === 'local' ? 'The next sync will replace the server version of this section.' :
          'The server version will replace the changes saved on this browser for this section.'}</p>
        <div className="actions">
          <Button disabled={busy} onClick={() => void resolve(choice)}>{choice === 'local' ? 'Confirm browser version' : 'Confirm server version'}</Button>
          <Button secondary disabled={busy} onClick={() => { restoreFocus.current = choice; setChoice(undefined); setError(''); }}>Cancel</Button>
        </div>
      </div> : <div className="actions" ref={choices}>
        {row.canCombine && <Button disabled={busy} onClick={() => void resolve('combine')}>Combine independent edits</Button>}
        <Button secondary disabled={busy} data-sync-choice="local" onClick={() => { setChoice('local'); setError(''); }}>Keep browser version</Button>
        <Button secondary disabled={busy} data-sync-choice="remote" onClick={() => { setChoice('remote'); setError(''); }}>Use server version</Button>
      </div>}
    </>}
    {error && <Notice error>{error}</Notice>}
  </div>;
}

function ProfileSettings({ profile, save }: { profile: ProfileData; save: (value: ProfileData) => Promise<void> }) {
  const [baseline, setBaseline] = useState(profile);
  const changed = profileFields(baseline) !== profileFields(profile);
  const [revision, reload] = useState(0);
  return <>{changed && <Button secondary onClick={() => { setBaseline(profile); reload(value => value + 1); }}>Load changed profile</Button>}
    <SubmitForm key={revision} disabled={changed} label="Save profile" onSave={async data => {
      const raw = text(data, 'calories');
      const next = { ...profile, ...readBasics(data), ...readSchedule(data), muscles: list(data, 'muscles'),
        calories: raw ? Number(raw) : null, units: (text(data, 'units') === 'lb' ? 'lb' : 'kg') as ProfileData['units'] };
      const error = onboardingError(0, next) ?? onboardingError(1, next) ?? onboardingError(3, next, raw);
      if (error) throw new Error(error);
      await save(next);
      setBaseline(next);
    }}>
      <Basics profile={baseline} /><Schedule profile={baseline} />
      <CheckboxGroup label="Muscle priorities" name="muscles" options={muscles} selected={baseline.muscles} />
      <Preferences profile={baseline} />
    </SubmitForm></>;
}
export function Settings({ signOut }: { signOut: () => Promise<void> }) {
  const profile = useWorkspace('profile');
  const [theme, setTheme] = useState(readTheme);
  const weight = useProgress();
  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState(false);
  return <Page title="Settings" description="Profile, appearance and account sync.">
    <div className="split">
      <div className="stack">{profile.value?.onboarded && <Panel title="Your profile">
        <ProfileSettings profile={profile.value} save={next => profile.save(next, { requireNoConflict: true })} />
      </Panel>}</div>
      <div className="stack">
        <Panel title="Sync"><div className="list">{workspaceSections.map(section => <SyncRow key={section} section={section} />)}</div>
          <div className="list-row spread"><strong>Weight</strong><a href={link('progress')}>Open weight sync</a></div>
          <Button secondary onClick={() => { profile.retry(); weight.retry(); }}>Sync now</Button></Panel>
        <Panel title="Appearance"><label>Theme<select value={theme} onChange={event => {
          const next = event.target.value === 'dark' ? 'dark' : event.target.value === 'light' ? 'light' : 'system';
          applyTheme(next); setTheme(next);
        }}><option value="system">Use system setting</option><option value="light">Light</option><option value="dark">Dark</option></select></label></Panel>
        <Panel title="Account"><div className="actions">
          {profile.value?.onboarded && <a className="button secondary" href={link('export')}>Export account data</a>}
          <Button secondary disabled={leaving} onClick={async () => {
            setLeaving(true); setError(false);
            try { await signOut(); } catch { setError(true); } finally { setLeaving(false); }
          }}>Sign out</Button>
        </div>{error && <Notice error>Sign-out could not finish. Try again.</Notice>}</Panel>
      </div>
    </div>
  </Page>;
}
