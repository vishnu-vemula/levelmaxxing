import { ApiFailure } from '@levelmaxing/client-core';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { WebConfig } from '../../platform/config.ts';
import { Brand, Button, Notice } from '../../shared/ui.tsx';
import { bindAccount, type Account, type Credential } from './account.ts';
export type { Account } from './account.ts';

export type Identity = {
  observe(listener: (credential: Credential | null) => void): () => void;
  authenticate(email: string, password: string, create: boolean): Promise<void>;
  authenticateWithGoogle(): Promise<void>;
  reset(email: string): Promise<void>;
  signOut(): Promise<void>;
};
export const authError = (error: unknown) => {
  const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
  switch (code) {
    case 'auth/email-already-in-use': return 'This email already has an account. Sign in or reset your password.';
    case 'auth/weak-password': return 'Choose a stronger password.';
    case 'auth/too-many-requests': return 'Too many attempts. Try again later.';
    case 'auth/network-request-failed': return 'Could not reach the sign-in service. Check your connection.';
    case 'auth/popup-blocked': return 'Allow pop-ups for Levelmaxing and try again.';
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request': return 'The Google sign-in window closed. Try again when you’re ready.';
    case 'auth/unauthorized-domain': return 'Google sign-in is unavailable on this address.';
    case 'auth/configuration-not-found':
    case 'auth/app-not-authorized': return 'Firebase Authentication is unavailable for this app. Check its Firebase project settings.';
    case 'auth/operation-not-allowed': return 'This sign-in method is currently unavailable.';
    case 'auth/account-exists-with-different-credential': return 'This email already has an account. Try signing in with your email and password.';
    case 'auth/user-mismatch': return 'Choose the Google account you used to sign in.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
    case 'auth/invalid-email': return 'Check your email and password and try again.';
    case 'auth/user-disabled': return 'This account is disabled.';
    case 'auth/multi-factor-auth-required': return 'Sign-in requires a second factor. Use your supported sign-in client for this account.';
    default: return 'The sign-in service could not complete the request.';
  }
};

type Access = { kind: 'checking' } | { kind: 'signed-out' } |
  { kind: 'blocked'; text: string } | { kind: 'signed-in'; account: Account; credential: Credential };

export function Session({ config, children }: {
  config: WebConfig;
  children: (account: Account, signOut: () => Promise<void>) => ReactNode;
}) {
  const [identity, setIdentity] = useState<Identity>();
  const [credential, setCredential] = useState<Credential | null>();
  const activeBind = useRef<AbortController | null>(null);
  const changeCredential = useCallback((next: Credential | null) => {
    activeBind.current?.abort();
    setCredential(next);
  }, []);
  const [access, setAccess] = useState<Access>({ kind: 'checking' });
  const [attempt, setAttempt] = useState(0);
  const [startupFailure, setStartupFailure] = useState(false);
  useEffect(() => {
    const options = config.identity;
    let alive = true;
    let unsubscribe: (() => void) | undefined;
    void import('./firebase.ts').then(({ firebaseIdentity }) => {
      if (!alive) return;
      const provider = firebaseIdentity(options);
      setIdentity(provider);
      unsubscribe = provider.observe(changeCredential);
    }).catch(() => { if (alive) setStartupFailure(true); });
    return () => { alive = false; unsubscribe?.(); };
  }, [config, changeCredential]);

  useEffect(() => {
    if (credential === undefined) return;
    if (credential === null) {
      setAccess({ kind: 'signed-out' });
      return;
    }
    const lifetime = new AbortController();
    activeBind.current = lifetime;
    setAccess({ kind: 'checking' });
    void bindAccount(config, credential, lifetime.signal, { deniedSession: () => {
      lifetime.abort();
      setAccess({ kind: 'blocked', text: 'Your account session expired or access changed. Sign in again or retry the connection.' });
    } }).then(account => {
      if (!lifetime.signal.aborted) setAccess({ kind: 'signed-in', account, credential });
    }).catch(error => {
      if (lifetime.signal.aborted) return;
      const denied = error instanceof ApiFailure && [401, 403].includes(error.status);
      setAccess({ kind: 'blocked', text: denied ? 'This sign-in could not open a participant account.'
        : 'The Levelmaxing API could not be reached. Check your connection and retry.' });
    });
    return () => {
      lifetime.abort();
      if (activeBind.current === lifetime) activeBind.current = null;
    };
  }, [config, credential, attempt]);

  async function signOut() {
    activeBind.current?.abort();
    setAccess({ kind: 'checking' });
    try {
      await identity?.signOut();
      changeCredential(null);
      setAccess({ kind: 'signed-out' });
    } catch (error) {
      setAccess({ kind: 'blocked', text: 'Sign-out could not finish. Try again.' });
      throw error;
    }
  }
  if (access.kind === 'signed-in' && credential === access.credential) return children(access.account, signOut);
  return <main className="access-layout">
    <section className="access-image"><Brand /><div><h2>Make progress you can see.</h2>
      <p>Training, nutrition and check-ins in one place.</p></div></section>
    <section className="access-panel">
      <div className="access-form">
        <div className="access-brand"><Brand /></div>
        {startupFailure ? <><h1>Sign-in unavailable</h1><Notice error>Reload to try again.</Notice></> :
          (access.kind === 'checking' || access.kind === 'signed-in') ? <><h1>Opening Levelmaxing</h1><p role="status">Checking your account…</p></> :
          access.kind === 'blocked' ? <><h1>Could not open account</h1><Notice error>{access.text}</Notice>
            <div className="actions"><Button onClick={() => setAttempt(value => value + 1)}>Retry connection</Button>
              <Button secondary onClick={() => void signOut().catch(() => setAccess({ kind: 'blocked', text: 'Sign-out could not finish. Try again.' }))}>Use another account</Button></div></> :
          identity && <SignIn identity={identity} />}
      </div>
    </section>
  </main>;
}

function SignIn({ identity }: { identity: Identity }) {
  const [mode, setMode] = useState<'signin' | 'create' | 'reset'>('signin');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState<'email' | 'google' | null>(null);
  const pending = useRef(false);
  const [notice, setNotice] = useState<{ text: string; error?: boolean }>();

  async function run(method: 'email' | 'google', action: () => Promise<void>) {
    if (pending.current) return;
    pending.current = true;
    setBusy(method);
    setNotice(undefined);
    try { await action(); }
    catch (error) { setNotice({ text: authError(error), error: true }); }
    finally {
      pending.current = false;
      setBusy(null);
    }
  }

  return <>
    <h1>{mode === 'create' ? 'Create an account' : mode === 'reset' ? 'Reset your password' : 'Welcome back'}</h1>
    <p>{mode === 'signin' ? 'Sign in to your Levelmaxing account.' :
      mode === 'reset' ? "We'll send you a link to set a new password." : 'Use the same account on the web and mobile.'}</p>
    <form className="stack" key={mode} onSubmit={event => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      const submittedEmail = String(data.get('email') ?? '').trim();
      const password = String(data.get('password') ?? '');
      void run('email', async () => {
        if (mode === 'reset') {
          try { await identity.reset(submittedEmail); }
          catch (error) {
            if (!(typeof error === 'object' && error && 'code' in error && error.code === 'auth/user-not-found')) throw error;
          }
          setNotice({ text: 'A reset link will be sent if an account exists for this email.' });
        } else {
          await identity.authenticate(submittedEmail, password, mode === 'create');
        }
      });
    }}>
      <label>Email<input type="email" name="email" autoComplete="email" value={email} onChange={event => setEmail(event.target.value)} required /></label>
      {mode !== 'reset' && <label>Password
        <input name="password" type="password" autoComplete={mode === 'create' ? 'new-password' : 'current-password'}
          minLength={mode === 'create' ? 6 : undefined} required /></label>}
      <Button type="submit" disabled={busy !== null}>{busy === 'email' ? 'Please wait.' : mode === 'reset' ? 'Send reset link' : mode === 'create' ? 'Create account' : 'Sign in'}</Button>
    </form>
    {mode === 'signin' && <Button secondary disabled={busy !== null} onClick={() => void run('google', () => identity.authenticateWithGoogle())}>
      {busy === 'google' ? 'Connecting to Google…' : 'Continue with Google'}
    </Button>}
    {notice && <Notice error={notice.error}>{notice.text}</Notice>}
    <div className="actions">
      {(mode === 'create' || mode === 'reset') && <Button secondary disabled={busy !== null} onClick={() => { setNotice(undefined); setMode('signin'); }}>Back to sign in</Button>}
      {mode === 'signin' && <><Button secondary disabled={busy !== null} onClick={() => { setNotice(undefined); setMode('create'); }}>Create account</Button>
        <Button secondary disabled={busy !== null} onClick={() => { setNotice(undefined); setMode('reset'); }}>Forgot password?</Button></>}
    </div>
  </>;
}
