import { ApiFailure, getAccountExportPage, getArchiveExportPage } from '@levelmaxing/client-core';
import { ACCOUNT_EXPORT_FORMAT, type WorkspaceHistoryCursor, type WorkspaceHistoryKind } from '@levelmaxing/contracts';
import { useEffect, useRef, useState } from 'react';
import { link } from '../../app/navigation.ts';
import { Button, downloadFile, Notice, Page, Panel, SubmitForm, text } from '../../shared/ui.tsx';
import { authError, type Account } from '../session/index.tsx';

type Position = { kind: 'account'; cursor: string | null } |
  { kind: WorkspaceHistoryKind; cursor: WorkspaceHistoryCursor | null };
type Download = { filename: string; body: string; index: number; next: Position | null };

export function ExportData({ account }: { account: Account }) {
  const confirmation = account.confirm;
  const confirmationText = confirmation?.method === 'google' ? 'Confirm with Google' : 'Confirm your password';
  const [download, setDownload] = useState<Download>();
  const [mustConfirm, setMustConfirm] = useState(Boolean(account.confirm));
  const [retrieved, setRetrieved] = useState(false);
  const request = useRef<AbortController | null>(null);
  const exportId = useRef<string | null>(null);
  const startedAt = useRef<string | null>(null);
  useEffect(() => () => request.current?.abort(), [account]);

  async function page(position: Position, index: number, password: string) {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const { signal } = controller;
    if (confirmation && mustConfirm) {
      try {
        if (confirmation.method === 'google') await confirmation.run();
        else await confirmation.run(password);
      }
      catch (error) { throw new Error(authError(error)); }
    }
    signal.throwIfAborted();
    const id = exportId.current ??= crypto.randomUUID();
    const started = startedAt.current ??= new Date().toISOString();
    let next: Position | null;
    let fields: Record<string, unknown>;
    try {
      if (position.kind === 'account') {
        const data = await getAccountExportPage(account.request, position.cursor, signal);
        next = data.weight.nextCursor ? { kind: 'account', cursor: data.weight.nextCursor } : { kind: 'meals', cursor: null };
        fields = { format: ACCOUNT_EXPORT_FORMAT, workspace: data.workspace,
          weight: { throughRevision: data.weight.highWater, groups: data.weight.groups }, hasMoreWeight: data.weight.nextCursor !== null };
      } else {
        const data = await getArchiveExportPage(account.request, position.kind, position.cursor, signal);
        next = data.next ? { kind: position.kind, cursor: data.next }
          : position.kind === 'meals' ? { kind: 'workouts', cursor: null } : null;
        fields = { format: 'levelmaxing-archived-records-v1', kind: position.kind,
          records: data.rows.map(({ id, date, value }) => ({ id, date, value })), hasMore: data.next !== null };
      }
    } catch (error) {
      if (error instanceof ApiFailure && error.code === 'recent_authentication_required') {
        setMustConfirm(true);
        throw new Error(confirmationText + ' again to continue with this export.');
      }
      if (error instanceof ApiFailure && ['route_not_found', 'history_unavailable'].includes(error.code)) {
        throw new Error('This server does not support this export page. Previously downloaded pages remain available.');
      }
      throw new Error('The export page could not be loaded. Check your connection and try again.');
    }
    signal.throwIfAborted();
    setMustConfirm(false);
    setRetrieved(false);
    setDownload({ index, next, filename: 'levelmaxing-' + position.kind + '-page-' + index + '.json',
      body: JSON.stringify({ ...fields, exportId: id, startedAt: started, index }, null, 2) });
  }
  function close() {
    request.current?.abort();
    exportId.current = null;
    startedAt.current = null;
    setDownload(undefined); setRetrieved(false); setMustConfirm(Boolean(account.confirm));
  }
  return <Page title="Export account data" description="Download synced profile, training, nutrition, journal, weight and archived records."
    actions={<a className="button secondary" href={link('settings')}>Back to settings</a>}>
    <Panel title={download ? 'Export page ' + download.index : 'Prepare a private export'}>
      {!download && <p>Sync queued changes first if you want them included. Download each JSON page to keep the complete export.</p>}
      {download && <div className="stack">
        <Button onClick={() => { downloadFile(download.body, download.filename); setRetrieved(true); }}>Download JSON page {download.index}</Button>
        {retrieved && <Notice>{download.next ? 'Download requested. Open the next page when you have saved this file.' : 'This is the final export page.'}</Notice>}
      </div>}
      {(!download || download.next) && <SubmitForm label={mustConfirm && confirmation?.method === 'google' ? confirmationText :
        download ? 'Load next page' : 'Prepare export'} success="" disabled={Boolean(download && !retrieved)}
        key={(download?.index ?? 0) + ':' + mustConfirm} onSave={data => page(download?.next ?? { kind: 'account', cursor: null },
          (download?.index ?? 0) + 1, String(data.get('password') ?? ''))}>
        {mustConfirm && confirmation?.method === 'password' &&
          <label>{confirmationText}<input type="password" name="password" autoComplete="current-password" autoFocus={Boolean(download)} required /></label>}
      </SubmitForm>}
      {download && <Button secondary onClick={close}>Close export</Button>}
    </Panel>
  </Page>;
}
