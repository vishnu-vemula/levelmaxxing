import { initializeApp } from 'firebase/app';
import {
  browserPopupRedirectResolver, browserSessionPersistence, createUserWithEmailAndPassword, EmailAuthProvider,
  GoogleAuthProvider, initializeAuth, onAuthStateChanged, reauthenticateWithCredential, reauthenticateWithPopup,
  sendPasswordResetEmail, signInWithEmailAndPassword, signInWithPopup, signOut, type User,
} from 'firebase/auth';
import type { WebConfig } from '../../platform/config.ts';
import type { Credential } from './account.ts';
import type { Identity } from './index.tsx';

export function firebaseIdentity(options: WebConfig['identity']): Identity {
  const app = initializeApp(options, 'levelmaxing-participant');
  const auth = initializeAuth(app, { persistence: browserSessionPersistence });
  const google = new GoogleAuthProvider();
  google.setCustomParameters({ prompt: 'select_account' });

  function assertCurrentUser(user: User) {
    if (auth.currentUser !== user) throw new Error('The signed-in account changed.');
  }

  function confirmation(user: User, method: 'password' | 'google' | undefined): Credential['confirm'] {
    const email = user.email;
    if (method === 'password' && email) {
      return { method: 'password', async run(password) {
        assertCurrentUser(user);
        await reauthenticateWithCredential(user, EmailAuthProvider.credential(email, password));
      } };
    }
    if (method === 'google') {
      return { method: 'google', async run() {
        assertCurrentUser(user);
        await reauthenticateWithPopup(user, google, browserPopupRedirectResolver);
      } };
    }
  }

  return {
    observe(listener) {
      let revision = 0;
      const unsubscribe = onAuthStateChanged(auth, async user => {
        const observed = ++revision;
        if (!user) { listener(null); return; }
        const hasPassword = Boolean(user.email) && user.providerData.some(provider => provider.providerId === EmailAuthProvider.PROVIDER_ID);
        const hasGoogle = user.providerData.some(provider => provider.providerId === GoogleAuthProvider.PROVIDER_ID);
        let method: 'password' | 'google' | undefined = hasGoogle ? 'google' : hasPassword ? 'password' : undefined;
        if (hasPassword && hasGoogle) {
          const token = await user.getIdTokenResult().catch(() => undefined);
          if (token?.signInProvider === EmailAuthProvider.PROVIDER_ID) method = 'password';
        }
        if (observed !== revision || auth.currentUser !== user) return;
        listener({
          async token(force) {
            assertCurrentUser(user);
            return user.getIdToken(force);
          },
          confirm: confirmation(user, method),
        });
      });
      return () => { revision++; unsubscribe(); };
    },
    async authenticate(email, password, create) {
      if (create) await createUserWithEmailAndPassword(auth, email, password);
      else await signInWithEmailAndPassword(auth, email, password);
    },
    async authenticateWithGoogle() { await signInWithPopup(auth, google, browserPopupRedirectResolver); },
    reset: email => sendPasswordResetEmail(auth, email),
    signOut: () => signOut(auth),
  };
}
