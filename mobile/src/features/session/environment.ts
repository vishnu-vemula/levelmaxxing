// Metro supplies this constant in native bundles. config parsing also runs in Node build checks.
declare const __DEV__: boolean;

export type AuthEnvironment = {
  mode: 'cloud';
  api: string;
  firebase: { apiKey: string; projectId: string; appId: string };
  publishableKey?: string;
  googleClientId?: string;
};

export function parseEnvironment(values: {
  api?: string; apiKey?: string; projectId?: string; appId?: string; publishableKey?: string; googleClientId?: string;
}, debug: boolean): AuthEnvironment | null {
  const { apiKey, projectId, appId } = values;
  if (!values.api || !apiKey || !/^[A-Za-z0-9_-]+$/.test(apiKey) ||
      !projectId || !/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(projectId) ||
      !appId || !/^1:\d+:(?:web|android|ios):[A-Za-z0-9]+$/.test(appId)) return null;
  let endpoint: URL;
  try { endpoint = new URL(values.api); } catch { return null; }
  if (endpoint.search || endpoint.hash || endpoint.username || endpoint.password) return null;
  const loopback = ['localhost', '127.0.0.1', '[::1]', '10.0.2.2'].includes(endpoint.hostname);
  if (loopback && !debug) return null;
  if (endpoint.protocol !== 'https:' && !(loopback && endpoint.protocol === 'http:')) return null;
  const publishableKey = loopback ? undefined : values.publishableKey || undefined;
  if (publishableKey && !publishableKey.startsWith('sb_publishable_')) return null;
  if (!endpoint.pathname.endsWith('/')) endpoint.pathname += '/';
  return { mode: 'cloud', api: endpoint.href, firebase: { apiKey, projectId, appId }, publishableKey,
    googleClientId: values.googleClientId };
}

export function readEnvironment() {
  return parseEnvironment({
    api: process.env.APP_PUBLIC_API_URL, apiKey: process.env.APP_PUBLIC_FIREBASE_API_KEY,
    projectId: process.env.APP_PUBLIC_FIREBASE_PROJECT_ID, appId: process.env.APP_PUBLIC_FIREBASE_APP_ID,
    publishableKey: process.env.APP_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    googleClientId: process.env.APP_PUBLIC_GOOGLE_WEB_CLIENT_ID,
  }, __DEV__);
}
