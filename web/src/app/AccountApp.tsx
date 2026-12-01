import { createWorkspaceTransport, decodeReplica, emptyReplica, WorkspaceController } from '@levelmaxing/client-core';
import { useEffect, useRef, useState } from 'react';
import { Archive, ExportData } from '../features/account-data/index.ts';
import { CheckIn, Coach, Library } from '../features/journal/index.ts';
import { Diary, Groceries, Recipes } from '../features/nutrition/index.ts';
import { Profile, Settings } from '../features/profile/index.ts';
import { Progress, ProgressBoundary, useProgress } from '../features/progress/index.ts';
import type { Account } from '../features/session/index.tsx';
import { Today } from '../features/today/index.tsx';
import { Training } from '../features/training/index.ts';
import { WorkspaceContext, useWorkspace } from '../features/workspace/index.tsx';
import { openVault, type Vault } from '../platform/vault.ts';
import { Brand, Button, Notice, Panel } from '../shared/ui.tsx';
import { link, useRoute, type Destination } from './navigation.ts';

const daily: [Destination, string, string][] = [
  ['today', 'Today', 'today'], ['training', 'Training', 'training'], ['nutrition', 'Nutrition', 'nutrition'],
  ['progress', 'Progress', 'progress'], ['check-in', 'Check-ins', 'check'], ['coach', 'Daily review', 'coach'],
];
const extras: [Destination, string, string][] = [
  ['library', 'Library', 'library'], ['recipes', 'Recipes', 'recipes'], ['groceries', 'Groceries', 'basket'],
  ['archive', 'Archive', 'archive'], ['settings', 'Settings', 'settings'],
];
const icons: Record<string, string> = {
  today: 'M3 10 12 3l9 7v11H3z M9 21v-7h6v7',
  training: 'M3 10v4m3-7v10m12-10v10m3-7v4M6 12h12',
  nutrition: 'M5 3v7m4-7v7m4-7v7c0 4-8 4-8 0m4 3v8m10-18c-3 2-3 8 0 9h2m0-9v18',
  progress: 'M3 3v18h18M6 16l5-6 4 3 6-7',
  check: 'M7 4H4v17h16V4h-3M8 3h8v4H8z M8 14l3 3 5-6',
  coach: 'M12 3l2 6 6 3-6 2-2 7-2-7-6-2 6-3z',
  library: 'M3 4h7l2 3 2-3h7v15h-7l-2 2-2-2H3z M12 7v14',
  recipes: 'M4 4h16v16H4z M8 8h8m-8 4h8m-8 4h4',
  basket: 'M3 10h18l-2 10H5z M7 10l4-7m2 0 4 7',
  archive: 'M4 9v11h16V9M3 4h18v5H3z M9 13h6',
  settings: 'M12 3v4m0 10v4M3 12h4m10 0h4M6 6l3 3m6 6 3 3M6 18l3-3m6-6 3-3 M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8',
};
function Nav({ items, page, label }: { items: typeof daily; page: Destination; label: string }) {
  return <nav aria-label={label}>{items.map(([to, title, icon]) => <a key={to} href={link(to)} aria-current={page === to ? 'page' : undefined}>
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d={icons[icon]} /></svg><span>{title}</span>
  </a>)}</nav>;
}

export function AccountApp({ account, signOut }: { account: Account; signOut: () => Promise<void> }) {
  const [context, setContext] = useState<{ vault: Vault; workspace: WorkspaceController }>();
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const lifetime = new AbortController();
    const controller = new WorkspaceController(() => crypto.randomUUID());
    let opened: Vault | undefined;
    setContext(undefined);
    setError('');
    void openVault(account.scope, lifetime.signal).then(vault => {
      if (lifetime.signal.aborted) { void vault.close(); return; }
      opened = vault;
      controller.connect(createWorkspaceTransport(account.request));
      void controller.start(async () => ({
        async read(section) {
          const raw = await vault.read('workspace/' + section);
          if (raw === null) return emptyReplica;
          const replica = decodeReplica(section, raw);
          if (!replica) throw new Error('The saved workspace could not be read.');
          return replica;
        },
        write: (section, replica) => vault.write('workspace/' + section, replica),
        async close() {},
      }));
      setContext({ vault, workspace: controller });
    }).catch(error => {
      if (!lifetime.signal.aborted) setError(error instanceof Error ? error.message : 'The browser workspace could not open.');
    });
    const refresh = controller.syncAll;
    window.addEventListener('online', refresh);
    window.addEventListener('focus', refresh);
    const timer = window.setInterval(() => { if (!document.hidden) refresh(); }, 30_000);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('online', refresh);
      window.removeEventListener('focus', refresh);
      // Let controller writes settle before releasing this account to another tab.
      void controller.close().finally(() => {
        lifetime.abort();
        void opened?.close();
      });
    };
  }, [account, attempt]);

  if (!context) return <main className="setup-card"><Brand /><h1>Open your workspace</h1>
    {error ? <><Notice error>{error}</Notice><Button onClick={() => setAttempt(value => value + 1)}>Retry</Button></> :
      <Notice>Opening secure browser storage…</Notice>}
    <Button secondary onClick={() => void signOut().catch(() => setError('Sign-out could not finish. Try again.'))}>Sign out</Button>
  </main>;
  return <WorkspaceContext.Provider value={context.workspace}>
    <ProgressBoundary request={account.request} vault={context.vault}>
      <Shell account={account} signOut={signOut} vault={context.vault} />
    </ProgressBoundary>
  </WorkspaceContext.Provider>;
}

function Shell({ account, signOut, vault }: { account: Account; signOut: () => Promise<void>; vault: Vault }) {
  const { page, params } = useRoute();
  const main = useRef<HTMLElement>(null);
  const priorPage = useRef(page);
  const profile = useWorkspace('profile');
  const [signOutError, setSignOutError] = useState(false);
  useEffect(() => {
    if (priorPage.current !== page) {
      main.current?.focus();
      scrollTo(0, 0);
    }
    priorPage.current = page;
  }, [page]);
  const leaving = async () => {
    try { await signOut(); }
    catch { setSignOutError(true); }
  };
  const progress = useProgress();
  const pending = [profile, useWorkspace('training'), useWorkspace('nutrition'), useWorkspace('journal')];
  const needsAttention = pending.some(item => item.status === 'conflict' || item.status === 'unavailable') || ['repair', 'unavailable', 'signin'].includes(progress.status);
  const syncing = pending.some(item => item.status === 'syncing' || item.status === 'loading') || progress.status === 'syncing' || progress.status === 'loading';
  const offline = pending.some(item => item.status === 'offline') || progress.status === 'offline';
  const status = needsAttention ? 'Sync needs attention' : offline ? 'Waiting for connection' : syncing ? 'Syncing' : 'Synced';
  const setup = !profile.value?.onboarded;
  if (setup && (profile.status === 'loading' || (!profile.value && profile.status === 'syncing'))) {
    return <main className="setup-card"><Brand /><h1>Opening your profile</h1><Notice>Checking your saved setup…</Notice></main>;
  }
  if (setup && (profile.status === 'conflict' || profile.status === 'unavailable' || (!profile.value && profile.status === 'offline'))) {
    return <main className="setup-card"><Brand /><h1>Profile needs attention</h1>
      <Settings signOut={leaving} /><Button secondary onClick={profile.retry}>Retry connection</Button></main>;
  }
  if (setup) return <main className="setup-card"><Brand /><Profile /><Button secondary onClick={() => void leaving()}>Sign out</Button>
    {signOutError && <Notice error>Sign-out could not finish. Try again.</Notice>}</main>;

  let content;
  switch (page) {
    case 'training': content = <Training view={params.get('view')} />; break;
    case 'nutrition': content = <Diary day={params.get('date')} recipeId={params.get('recipe')} request={account.request} />; break;
    case 'progress': content = <Progress />; break;
    case 'library': content = <Library request={account.request} />; break;
    case 'check-in': content = <CheckIn day={params.get('date')} />; break;
    case 'coach': content = <Coach />; break;
    case 'recipes': content = <Recipes />; break;
    case 'groceries': content = <Groceries />; break;
    case 'archive': content = <Archive account={account} vault={vault} requestedKind={params.get('kind')} />; break;
    case 'settings': content = <Settings signOut={leaving} />; break;
    case 'export': content = <ExportData account={account} />; break;
    default: content = <Today day={params.get('date')} />;
  }
  return <div className="shell">
    <a className="skip" href="#main" onClick={event => { event.preventDefault(); main.current?.focus(); }}>Skip to content</a>
    <aside className="sidebar">
      <a href={link('today')} className="home-link" aria-label="Levelmaxing home"><Brand /></a>
      <Nav items={daily} page={page} label="Daily tracking" />
      <Nav items={extras} page={page === 'export' ? 'settings' : page} label="More tools" />
      <a className="sidebar-account" href={link('settings')}>
        <span className="avatar" aria-hidden="true">{profile.value?.name.trim().charAt(0).toUpperCase()}</span>
        <span><strong>{profile.value?.name}</strong><small>Account settings</small></span>
      </a>
    </aside>
    <div className="main-area">
      <header className="topbar"><a className="compact-brand" href={link('today')}><Brand /></a>
        <span className="desktop-caption">Your workspace</span>
        <a className={'sync-chip ' + (status === 'Synced' ? 'synced' : '')} href={link('settings')}><span aria-hidden="true" />{status}</a>
      </header>
      <details className="mobile-more" key={page}><summary>More tools</summary><Nav items={[...daily.slice(4), ...extras]} page={page} label="More tools" /></details>
      <main id="main" tabIndex={-1} ref={main} className="main-content">
        {signOutError && <Notice error>Sign-out could not finish. Try again.</Notice>}
        {needsAttention && page !== 'settings' && <Notice error>Some account data needs attention. <a href={link('settings')}>Open sync settings</a>.</Notice>}
        {content}
      </main>
    </div>
    <div className="mobile-nav"><Nav items={daily.slice(0, 4)} page={page} label="Daily tracking" /></div>
  </div>;
}
