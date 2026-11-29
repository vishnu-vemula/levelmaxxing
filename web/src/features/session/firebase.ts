import { initializeApp } from 'firebase/app';
import {
  browserSessionPersistence, createUserWithEmailAndPassword, EmailAuthProvider, initializeAuth,
  onAuthStateChanged, reauthenticateWithCredential, sendPasswordResetEmail, signInWithEmailAndPassword, signOut,
} from 'firebase/auth';
import type { WebConfig } from '../../platform/config.ts';
import type { Identity } from './index.tsx';

export function firebaseIdentity({ kind: _kind, ...options }: Extract<WebConfig['identity'], { kind: 'firebase' }>): Identity {
  const app = initializeApp(options, 'levelmaxing-participant');
  const auth = initializeAuth(app, { persistence: browserSessionPersistence });
  return {
    observe: listener => onAuthStateChanged(auth, user => listener(user ? {
      async token(force) {
        if (auth.currentUser !== user) throw new Error('The signed-in account changed.');
        return user.getIdToken(force);
      },
      async confirm(password) {
        if (auth.currentUser !== user || !user.email) throw new Error('The signed-in account changed.');
        await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, password));
      },
    } : null)),
    async authenticate(email, password, create) {
      if (create) await createUserWithEmailAndPassword(auth, email, password);
      else await signInWithEmailAndPassword(auth, email, password);
    },
    reset: email => sendPasswordResetEmail(auth, email),
    signOut: () => signOut(auth),
  };
}
