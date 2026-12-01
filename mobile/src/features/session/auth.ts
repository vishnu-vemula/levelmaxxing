import 'react-native-url-polyfill/auto';
import { getApps, initializeApp } from 'firebase/app';
import * as firebaseAuth from 'firebase/auth';
import {
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  GoogleAuthProvider,
  signInWithCredential,
  getAuth,
  initializeAuth,
  onIdTokenChanged,
  reauthenticateWithCredential,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut as firebaseSignOut,
  type Persistence,
  type User,
} from 'firebase/auth';
import { clearGoogleSession, googlePicker } from '../../platform/google-signin.ts';
import { createApiRequester } from '../../platform/api.ts';
import { openCipher, type CipherDatabase } from '../../platform/sqlcipher.ts';
import { resolveAccountSession } from './api.ts';
import { firebaseVaultScope, interruption, resolveFirebaseSession, type AuthStorage, type Session } from './firebase-session.ts';

export type { Session } from './firebase-session.ts';
export class AccountSetupPending extends Error {}
export type { AuthEnvironment } from './environment.ts';
export { readEnvironment } from './environment.ts';
import type { AuthEnvironment } from './environment.ts';

export interface AuthGateway {
  load(): Promise<Session | null>;
  signIn(fields: { email: string; password: string }): Promise<Session>;
  signInGoogle?: () => Promise<Session>;
  confirmIdentity(password: string): Promise<Session>;
  createAccount(fields: { email: string; password: string }): Promise<Session>;
  resetPassword(email: string): Promise<void>;
  signOut(): Promise<void>;
  subscribe(callback: (session: Session | null) => void, unavailable: () => void): () => void;
  foreground(enabled: boolean): void;
}

const vaults = new Map<string, Promise<CipherDatabase>>();
function authStorage(scope: string): AuthStorage {
  async function db(): Promise<CipherDatabase> {
    let flight = vaults.get(scope);
    if (!flight) {
      flight = (async () => {
        const connection = await openCipher('session', scope);
        try {
          await connection.execAsync('CREATE TABLE IF NOT EXISTS secure_storage (id TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL)');
          return connection;
        } catch (error) {
          await connection.closeAsync();
          throw error;
        }
      })();
      vaults.set(scope, flight);
    }
    try {
      return await flight;
    } catch (error) {
      vaults.delete(scope);
      throw error;
    }
  }
  return {
    async getItem(key: string): Promise<string | null> {
      return (await (await db()).getFirstAsync<{ value: string }>('SELECT value FROM secure_storage WHERE id = ?', [key]))?.value ?? null;
    },
    async setItem(key: string, value: string): Promise<void> {
      await (await db()).runAsync(
        'INSERT INTO secure_storage (id, value) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET value = excluded.value',
        [key, value],
      );
    },
    async removeItem(key: string): Promise<void> {
      await (await db()).runAsync('DELETE FROM secure_storage WHERE id = ?', [key]);
    },
  };
}

function nativePersistence(storage: AuthStorage): Persistence {
  // Firebase's shared declarations omit this export, which Metro loads from the React Native entry.
  const native = firebaseAuth as typeof firebaseAuth & { getReactNativePersistence?: (source: AuthStorage) => Persistence };
  if (!native.getReactNativePersistence) throw new Error('Firebase React Native persistence is unavailable.');
  return native.getReactNativePersistence(storage);
}

function missingGooglePicker(): never {
  throw new Error('Google sign-in is unavailable on this build.');
}

export function createAuth(environment: AuthEnvironment): AuthGateway {
  const scope = firebaseVaultScope(environment.firebase.projectId, environment.firebase.appId, environment.api);
  const storage = authStorage(scope);
  const picker = googlePicker(environment.googleClientId);
  const { api, firebase, publishableKey } = environment;
  const name = `levelmaxing-mobile:${scope}`;
  const existing = getApps().find(app => app.name === name);
  const client = existing ? getAuth(existing) : initializeAuth(initializeApp(firebase, name), {
    persistence: nativePersistence(storage),
  });

  let flight: { user: User; controller: AbortController; task: Promise<Session | null> } | undefined;
  let observer: (() => void) | undefined;
  let timer: ReturnType<typeof setInterval> | undefined;
  let signingOut = false;
  let establishedUser: User | null = null;

  function stopFlight() {
    flight?.controller.abort();
    flight = undefined;
  }

  async function resolve(user: User | null): Promise<Session | null> {
    if (signingOut) return null;
    if (user !== client.currentUser) throw interruption();
    if (user && flight?.user === user) return flight.task;
    stopFlight();
    if (!user) return null;
    const controller = new AbortController();
    const task = resolveFirebaseSession({
      user,
      storage,
      currentUser: () => client.currentUser,
      signal: controller.signal,
      verifiedAccount: async (token, signal) => (
        await resolveAccountSession(createApiRequester(api, token, publishableKey), signal)
      ).accountId,
    }).then(async (session): Promise<Session | null> => {
      if (!session) throw new AccountSetupPending('Firebase signed in, but the Levelmaxing account could not be opened.');
      if (!session.accessToken) return session;
      const providers = user.providerData.map(provider => provider.providerId);
      let method: Session['method'] = 'password';
      if (providers.includes(GoogleAuthProvider.PROVIDER_ID)) {
        method = 'google';
        if (providers.includes(EmailAuthProvider.PROVIDER_ID) &&
          (await user.getIdTokenResult()).signInProvider === EmailAuthProvider.PROVIDER_ID) method = 'password';
      }
      if (controller.signal.aborted || user !== client.currentUser) throw interruption();
      return { ...session, method };
    });
    const operation = { user, controller, task };
    flight = operation;
    try {
      return await task;
    } finally {
      if (flight === operation) flight = undefined;
    }
  }

  async function establish(user: User): Promise<Session> {
    const session = await resolve(user);
    if (signingOut || user !== client.currentUser) throw interruption();
    if (!session) throw new Error('No verified Levelmaxing account.');
    establishedUser = user;
    return session;
  }

  return {
    async load() {
      await client.authStateReady();
      const user = client.currentUser;
      const session = await resolve(user);
      if (signingOut || user !== client.currentUser) throw interruption();
      establishedUser = session ? user : null;
      return session;
    },
    async signIn({ email, password }) {
      const { user } = await signInWithEmailAndPassword(client, email.trim(), password);
      return establish(user);
    },
    ...(picker && { async signInGoogle() {
      const credential = GoogleAuthProvider.credential(await picker());
      const { user } = await signInWithCredential(client, credential);
      return establish(user);
    } }),
    async confirmIdentity(password) {
      const user = client.currentUser;
      const email = user?.email;
      if (!user || !email || signingOut || user !== establishedUser) throw new Error('Sign in before confirming your identity.');
      const provider = (await user.getIdTokenResult()).signInProvider;
      const credential = provider === GoogleAuthProvider.PROVIDER_ID
        ? GoogleAuthProvider.credential(await (picker ?? missingGooglePicker)())
        : EmailAuthProvider.credential(email, password);
      if (signingOut || client.currentUser !== user) throw interruption();
      await reauthenticateWithCredential(user, credential);
      const accessToken = await user.getIdToken(true);
      if (signingOut || client.currentUser !== user || establishedUser !== user) throw interruption();
      const { accountId } = await resolveAccountSession(createApiRequester(api, accessToken, publishableKey));
      if (signingOut || client.currentUser !== user || establishedUser !== user) throw interruption();
      return { accountId, accessToken };
    },
    async createAccount({ email, password }) {
      const { user } = await createUserWithEmailAndPassword(client, email.trim(), password);
      try {
        await user.getIdToken(true);
        return await establish(user);
      } catch (error) {
        if (error instanceof Error && error.name === 'AbortError') throw error;
        throw new AccountSetupPending('The Firebase account was created but its Levelmaxing session could not be verified.', { cause: error });
      }
    },
    resetPassword(email) {
      return sendPasswordResetEmail(client, email.trim());
    },
    async signOut() {
      signingOut = true;
      stopFlight();
      try {
        await firebaseSignOut(client);
        establishedUser = null;
        if (picker) await clearGoogleSession().catch(() => undefined);
      } finally {
        signingOut = false;
      }
    },
    subscribe(callback, unavailable) {
      let active = true;
      let revision = 0;
      const publish = () => {
        const event = ++revision;
        const user = client.currentUser;
        // A token refresh for the same user keeps the current data mounted. An
        // account switch closes that scope immediately while the new one binds.
        if (flight && user !== flight.user) stopFlight();
        if (establishedUser && establishedUser !== user) {
          establishedUser = null;
          callback(null);
        }
        void resolve(user).then(session => {
          if (!active || event !== revision || user !== client.currentUser) return;
          establishedUser = session ? user : null;
          callback(session);
        }, error => {
          if (active && event === revision && user === client.currentUser &&
            !(error instanceof Error && error.name === 'AbortError')) {
            establishedUser = null;
            unavailable();
          }
        });
      };
      observer = () => {
        if (signingOut) return;
        void client.authStateReady().then(() => { if (active && !signingOut) publish(); }, () => {
          if (active && !signingOut) unavailable();
        });
      };
      const unsubscribe = onIdTokenChanged(client, publish);
      return () => {
        active = false;
        observer = undefined;
        stopFlight();
        unsubscribe();
      };
    },
    foreground(enabled) {
      if (timer !== undefined) clearInterval(timer);
      timer = undefined;
      if (!enabled) return;
      observer?.();
      timer = setInterval(() => observer?.(), 60_000);
    },
  };
}
