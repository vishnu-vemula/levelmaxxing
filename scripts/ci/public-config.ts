import { appendFileSync } from 'node:fs';
import { readConfiguration } from '../../backend/admin/src/shared/config.ts';
import { parseEnvironment } from '../../mobile/src/features/session/environment.ts';
import { readConfig } from '../../web/src/platform/config.ts';

const fixture: Record<string, string> = {
  VITE_FIREBASE_PROJECT_ID: 'demo-levelmaxing',
  VITE_FIREBASE_API_KEY: 'AIza' + '0'.repeat(35),
  VITE_FIREBASE_APP_ID: '1:100000000000:web:000000',
  APP_PUBLIC_API_URL: 'https://api.example.invalid/functions/v1/api',
  APP_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_ci_fixture',
  APP_PUBLIC_GOOGLE_WEB_CLIENT_ID: '100000000000-ci.apps.googleusercontent.com',
};

export function publicBuildConfig(owner: boolean, variables: Record<string, string | undefined>): Record<string, string> {
  const input = owner ? variables : fixture;
  const values = Object.fromEntries([...Object.keys(fixture), 'VITE_FIREBASE_AUTH_DOMAIN']
    .map(key => [key, input[key] ?? '']));
  for (const [key, value] of Object.entries(values)) {
    if (/[\r\n\0]/.test(value) || (key !== 'VITE_FIREBASE_AUTH_DOMAIN' && !value)) {
      throw new Error('Missing or invalid public build variable ' + key);
    }
  }
  const web = readConfig(values, new URL('https://candidate.example.invalid'));
  const admin = readConfiguration(values);
  const mobile = parseEnvironment({
    ...web.identity, api: values.APP_PUBLIC_API_URL,
    publishableKey: values.APP_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    googleClientId: values.APP_PUBLIC_GOOGLE_WEB_CLIENT_ID,
  }, false);
  if (admin.identity.kind !== 'firebase' || !mobile ||
      !/^\d+-[\w-]+\.apps\.googleusercontent\.com$/.test(mobile.googleClientId ?? '')) {
    throw new Error('The public settings must support Firebase sign-in on all three clients.');
  }
  if (owner && (web.identity.projectId.startsWith('demo-') || new URL(mobile.api).hostname.endsWith('.invalid'))) {
    throw new Error('The owner candidate requires a configured Firebase project and API.');
  }
  return { ...values, VITE_LEVELMAXING_AUTH_MODE: 'firebase', VITE_LEVELMAXING_API_BASE: '/api',
    APP_PUBLIC_FIREBASE_PROJECT_ID: web.identity.projectId, APP_PUBLIC_FIREBASE_API_KEY: web.identity.apiKey,
    APP_PUBLIC_FIREBASE_APP_ID: web.identity.appId };
}

if (import.meta.main) {
  if (!process.env.GITHUB_ENV) throw new Error('A GitHub Actions environment file is required.');
  const config = publicBuildConfig(process.env.OWNER_CONFIGURATION === 'true', process.env);
  appendFileSync(process.env.GITHUB_ENV, Object.entries(config).map(([k, v]) => k + '=' + v + '\n').join(''));
}
