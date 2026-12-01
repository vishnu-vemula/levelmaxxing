export type WebConfig = {
  apiBase: string;
  storageScope: string;
  identity: { apiKey: string; projectId: string; appId: string; authDomain: string };
};

export function readConfig(env: Record<string, unknown>, location: URL): WebConfig {
  const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname);
  if (location.protocol !== 'https:' && (!loopback || env.DEV !== true)) {
    throw new Error('Levelmaxing requires HTTPS.');
  }
  const apiBase = new URL('/api/', location).href;
  const { VITE_FIREBASE_API_KEY: apiKey, VITE_FIREBASE_PROJECT_ID: projectId,
    VITE_FIREBASE_APP_ID: appId, VITE_FIREBASE_AUTH_DOMAIN: configuredDomain } = env;
  const authDomain = configuredDomain === '' ? undefined : configuredDomain;
  if (typeof apiKey !== 'string' || !apiKey.trim() || typeof projectId !== 'string' ||
      !/^[a-z0-9-]+$/.test(projectId) || typeof appId !== 'string' || !appId.trim() ||
      (authDomain !== undefined && (typeof authDomain !== 'string' || !/^[a-z0-9.-]+$/i.test(authDomain)))) {
    throw new Error('Firebase configuration is incomplete.');
  }
  return { apiBase, storageScope: apiBase + projectId,
    identity: { apiKey, projectId, appId, authDomain: authDomain ?? projectId + '.firebaseapp.com' } };
}
