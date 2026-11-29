import { activeHistoryRows, ApiFailure, createHistoryApi, createPendingHistoryStore, matchesHistorySelection, prepareHistoryCommand, sameWorkspaceValue, unsupportedHistory } from '@levelmaxing/client-core';
import {
  parseWorkspaceHistoryKind, WORKSPACE_HISTORY_BODY_MAX, WORKSPACE_HISTORY_MOVE_MAX, type WorkspaceHistoryKind, type WorkspaceHistoryMove,
  type WorkspaceHistoryPage, type WorkspaceHistoryRow,
} from '@levelmaxing/contracts';
import { useEffect, useMemo, useRef, useState } from 'react';
import { link } from '../../app/navigation.ts';
import type { Vault } from '../../platform/vault.ts';
import { Button, Notice, Page, Panel, SubmitForm } from '../../shared/ui.tsx';
import type { Account } from '../session/index.tsx';
import { useWorkspace } from '../workspace/index.tsx';

export function Archive({ account, vault, requestedKind }: { account: Account; vault: Vault; requestedKind?: string | null }) {
  const kind = parseWorkspaceHistoryKind(requestedKind) ?? 'meals';
  return <Page title="Archive" description="Move completed workouts and food entries out of active history, or restore them later.">
    <nav className="tabs" aria-label="Archive views">{(['meals', 'workouts'] as const).map(item =>
      <a key={item} aria-current={kind === item ? 'page' : undefined} href={link('archive', { kind: item })}>{item === 'meals' ? 'Food entries' : 'Workouts'}</a>)}</nav>
    <ArchiveKind key={kind} account={account} vault={vault} kind={kind} />
  </Page>;
}
function ArchiveKind({ account, vault, kind }: { account: Account; vault: Vault; kind: WorkspaceHistoryKind }) {
  const meals = useWorkspace('nutrition');
  const workouts = useWorkspace('training');
  const workspace = kind === 'meals' ? meals : workouts;
  const api = useMemo(() => createHistoryApi(account.request), [account]);
  const store = useMemo(() => createPendingHistoryStore(async () => account.scope + '/history/' + kind, kind, {
    async read() {
      const stored = await vault.read('history/' + kind);
      if (stored !== null && typeof stored !== 'string') throw new Error('The saved archive operation could not be read.');
      return stored;
    },
    write: (_key, value) => vault.write('history/' + kind, value),
    remove: () => vault.remove('history/' + kind),
  }, WORKSPACE_HISTORY_BODY_MAX), [account, kind, vault]);
  const pageGeneration = useRef(0);
  const life = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const takingAction = useRef(false);
  const [pending, setPending] = useState<WorkspaceHistoryMove>();
  const [archive, setArchive] = useState<WorkspaceHistoryPage>();
  const [ready, setReady] = useState(false);
  const [archiveError, setArchiveError] = useState('');
  const [message, setMessage] = useState<{ text: string; error?: boolean }>();
  const [activeLimit, setActiveLimit] = useState(15);
  const [filter, setFilter] = useState('');
  const [selection, setSelection] = useState<Map<string, WorkspaceHistoryRow>>(new Map());
  const [chosen, setChosen] = useState<{ rows: WorkspaceHistoryRow[]; action: WorkspaceHistoryMove['action'] }>();
  const active = useMemo(() => activeHistoryRows(kind, workspace.value), [kind, workspace.value]);
  const query = filter.trim().toLocaleLowerCase();
  const filtered = active.filter(row => !query || row.value.name.toLocaleLowerCase().includes(query) || row.date.includes(query));
  const selected = (action: WorkspaceHistoryMove['action']) => [...selection].filter(([key]) => key.startsWith(action + '/')).map(([, row]) => row);
  function toggle(action: WorkspaceHistoryMove['action'], row: WorkspaceHistoryRow) {
    const key = action + '/' + row.id;
    setSelection(current => {
      const next = new Map(current);
      if (next.has(key)) next.delete(key);
      else if ([...next.keys()].filter(item => item.startsWith(action + '/')).length < WORKSPACE_HISTORY_MOVE_MAX) next.set(key, row);
      return next;
    });
  }

  async function load(signal: AbortSignal, before: WorkspaceHistoryPage['next'] = null) {
    const generation = ++pageGeneration.current;
    try {
      const next = await api.archivePage(kind, before, signal);
      if (signal.aborted || generation !== pageGeneration.current) return;
      setArchive(previous => before && previous ? {
        rows: [...new Map([...previous.rows, ...next.rows].map(row => [row.id, row])).values()], next: next.next,
      } : next);
      setArchiveError('');
    } catch (error) {
      if (!signal.aborted && generation === pageGeneration.current) setArchiveError(unsupportedHistory(error) ? 'This server does not offer record archives.' : 'Archive records could not be loaded. Try again.');
    }
  }
  useEffect(() => {
    const controller = new AbortController();
    life.current = controller;
    const { signal } = controller;
    void store.load().then(value => {
      if (!signal.aborted) { setPending(value); setReady(true); }
    }).catch(() => {
      if (!signal.aborted) setMessage({ text: 'The saved archive operation could not be read. Reload before retrying.', error: true });
    });
    void load(signal);
    return () => { controller.abort(); life.current = null; };
  }, [api, store]);

  async function action(work: (signal: AbortSignal) => Promise<void>) {
    const signal = life.current?.signal;
    if (!signal || signal.aborted || takingAction.current) return;
    takingAction.current = true;
    setBusy(true);
    if (ready) setMessage(undefined);
    try { await work(signal); }
    finally { if (!signal.aborted) setBusy(false); takingAction.current = false; }
  }
  async function send(command: WorkspaceHistoryMove, signal: AbortSignal) {
    setPending(command);
    try {
      const result = await api.move(command, signal);
      signal.throwIfAborted();
      await store.complete(command.operationId);
      setPending(undefined);
      setChosen(undefined);
      setSelection(new Map());
      workspace.retry();
      await load(signal);
      if (result.outcome === 'capacity') {
        setMessage({ text: 'The active section is full. Archive older entries before restoring.', error: true });
        return;
      }
      if (result.outcome !== 'applied') {
        setMessage({ text: 'The records changed. Review the latest list and try again.', error: true });
        return;
      }
      setMessage({ text: (command.action === 'archive' ? 'Archived ' : 'Restored ') + result.moved + (result.moved === 1 ? ' record.' : ' records.') });
    } catch (error) {
      if (error instanceof ApiFailure && error.status === 409 && error.code === 'history_operation_changed') {
        await store.complete(command.operationId);
        setPending(undefined);
        setSelection(new Map());
        setChosen(undefined);
        workspace.retry();
        await load(signal);
        setMessage({ text: 'The server already used that archive operation ID. Review the refreshed records before retrying.', error: true });
        return;
      }
      if (unsupportedHistory(error)) throw new Error('This server does not offer record moves. Your saved operation is retained.');
      throw error;
    }
  }
  const clean = workspace.status === 'saved' && !workspace.pending;
  return <div className="stack">
    {!clean && <Notice>Sync this section before starting a new archive move. <Button secondary onClick={workspace.retry}>Sync now</Button></Notice>}
    {message && <Notice error={message.error}>{message.text}</Notice>}
    {pending && <Panel title="Pending archive move">
      <p>This browser retained an archive operation. Retry it to confirm the outcome.</p>
      <SubmitForm label="Retry pending move" disabled={busy} onSave={() => action(signal => send(pending, signal))} />
    </Panel>}
    {chosen && !pending && <Panel focusTitle title={chosen.action === 'archive' ? 'Confirm archive' : 'Confirm restore'}>
      <ul className="plain-list">{chosen.rows.map(row => <li key={row.id}>{row.value.name} · {row.date}</li>)}</ul>
      <SubmitForm label={chosen.action === 'archive' ? 'Archive record' : 'Restore record'} disabled={!clean || !ready || busy}
        onSave={() => action(async signal => {
          const current = await api.activeSnapshot(kind, signal);
          const available = chosen.action === 'archive' ? active : archive?.rows ?? [];
          if (!matchesHistorySelection({ version: workspace.version, value: workspace.value }, current.snapshot, chosen.rows, available, sameWorkspaceValue)) {
            workspace.retry();
            await load(signal);
            throw new Error('The selected records changed. Cancel and review the latest entries before continuing.');
          }
          const command = prepareHistoryCommand(chosen.action, kind, chosen.rows, crypto.randomUUID(), current);
          if (!command) throw new Error('The selected record could not be moved. Refresh and try again.');
          signal.throwIfAborted();
          const saved = await store.stage(command);
          signal.throwIfAborted();
          if (saved.operationId !== command.operationId) {
            setPending(saved);
            return;
          }
          await send(saved, signal);
        })} />
      <Button secondary disabled={busy} onClick={() => setChosen(undefined)}>Cancel</Button>
    </Panel>}
    <div className="split">
      <Panel title="Active history">
        <label>Filter by name or date<input type="search" value={filter} maxLength={120} onChange={event => { setFilter(event.target.value); setActiveLimit(15); }} /></label>
        {selected('archive').length > 0 && <Button disabled={!clean || busy || Boolean(pending)} onClick={() => setChosen({ rows: selected('archive'), action: 'archive' })}>Review {selected('archive').length} to archive</Button>}
        {!filtered.length && <p>No matching active records to archive.</p>}
        {filtered.slice(0, activeLimit).map(row => <ArchiveRow key={row.id} row={row} label="Archive" disabled={!clean || !ready || busy || Boolean(pending)}
          checked={selection.has('archive/' + row.id)} toggle={() => toggle('archive', row)}
          select={() => setChosen({ rows: [row], action: 'archive' })} />)}
        {filtered.length > activeLimit && <Button secondary onClick={() => setActiveLimit(activeLimit + 15)}>Show more active records</Button>}
      </Panel>
      <Panel title="Archived records">
        {selected('restore').length > 0 && <Button disabled={!clean || busy || Boolean(pending)} onClick={() => setChosen({ rows: selected('restore'), action: 'restore' })}>Review {selected('restore').length} to restore</Button>}
        {archiveError && <Notice error>{archiveError} <Button secondary disabled={busy} onClick={() => void action(signal => load(signal))}>Retry</Button></Notice>}
        {!archive && !archiveError && <Notice>Loading archive…</Notice>}
        {archive?.rows.length === 0 && <p>No archived records.</p>}
        {archive?.rows.map(row => <ArchiveRow key={row.id} row={row} label="Restore" disabled={!clean || !ready || busy || Boolean(pending)}
          checked={selection.has('restore/' + row.id)} toggle={() => toggle('restore', row)}
          select={() => setChosen({ rows: [row], action: 'restore' })} />)}
        {archive?.next && <Button secondary disabled={busy} onClick={() => void action(signal => load(signal, archive.next))}>Load more archived records</Button>}
      </Panel>
    </div>
  </div>;
}
function ArchiveRow({ row, label, disabled, select, checked, toggle }: {
  row: WorkspaceHistoryRow; label: string; disabled: boolean; select(): void; checked: boolean; toggle(): void;
}) {
  return <div className="list-row spread"><div><strong>{row.value.name}</strong><p>{row.date}</p></div>
    <div className="actions"><label className="archive-select"><input type="checkbox" checked={checked} disabled={disabled} onChange={toggle} />
      <span className="sr-only">Select {row.value.name} on {row.date} for {label.toLowerCase()}</span></label>
      <Button secondary disabled={disabled} onClick={select}>{label} {row.value.name}</Button></div></div>;
}
