import { mobilePalette } from '@levelmaxing/design-tokens';
import { Component, useEffect, type PropsWithChildren } from 'react';
import { Session } from '../features/session/index.tsx';
import { readConfig } from '../platform/config.ts';
import { applyTheme, readTheme } from '../shared/theme.ts';
import { Brand, Notice } from '../shared/ui.tsx';
import { AccountApp } from './AccountApp.tsx';

const config = (() => {
  try { return readConfig(import.meta.env, new URL(location.href)); }
  catch { return null; }
})();
function installTokens() {
  const styles = document.documentElement.style;
  for (const [mode, roles] of Object.entries(mobilePalette)) {
    for (const [role, color] of Object.entries(roles)) styles.setProperty('--' + mode + '-' + role, color);
  }
  applyTheme(readTheme());
}

class ErrorBoundary extends Component<PropsWithChildren, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    return this.state.failed ? <main className="setup-card"><Brand /><h1>Levelmaxing stopped unexpectedly</h1>
      <Notice error>Reload this page to reopen your account.</Notice><button className="button" onClick={() => location.reload()}>Reload</button></main> :
      this.props.children;
  }
}

export function App() {
  useEffect(installTokens, []);
  return <ErrorBoundary>
    {config ? <Session config={config}>{(account, signOut) => <AccountApp key={account.scope} account={account} signOut={signOut} />}</Session> :
      <main className="setup-card"><Brand /><h1>Connect Levelmaxing</h1>
        <Notice error>Configure Firebase for this web app, or start the local development server with development access enabled.</Notice></main>}
  </ErrorBoundary>;
}
