import assert from 'node:assert/strict';
import { test } from 'node:test';
import { publicBuildConfig } from './ci/public-config.ts';

test('pull request builds use only public fixtures regardless of repository configuration', () => {
  const config = publicBuildConfig(false, { VITE_FIREBASE_PROJECT_ID: 'another-project', DATABASE_URL: 'private' });
  assert.equal(config.APP_PUBLIC_FIREBASE_PROJECT_ID, 'demo-levelmaxing');
  assert.equal(config.APP_PUBLIC_FIREBASE_PROJECT_ID, config.VITE_FIREBASE_PROJECT_ID);
  assert.equal(Object.hasOwn(config, 'DATABASE_URL'), false);
});

test('owner builds require complete valid public configuration and reject workflow environment injection', () => {
  assert.throws(() => publicBuildConfig(true, {}));
  const fixture = publicBuildConfig(false, {});
  assert.throws(() => publicBuildConfig(true, fixture));
  const config = { ...fixture, APP_PUBLIC_API_URL: 'https://stage.example.test/api',
    VITE_FIREBASE_PROJECT_ID: 'stage-project' };
  assert.equal(publicBuildConfig(true, config).APP_PUBLIC_FIREBASE_PROJECT_ID, 'stage-project');
  for (const values of [
    { APP_PUBLIC_API_URL: 'http://127.0.0.1/api' }, { APP_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_secret_private' },
    { VITE_FIREBASE_APP_ID: '' }, { APP_PUBLIC_GOOGLE_WEB_CLIENT_ID: 'x\nUNEXPECTED=value' },
  ]) assert.throws(() => publicBuildConfig(true, { ...config, ...values }));
});
