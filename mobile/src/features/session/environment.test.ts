import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseEnvironment } from './environment.ts';

const firebase = { apiKey: 'fixture-key', projectId: 'fixture-project', appId: '1:123:web:abc' };

test('a debug USB or emulator endpoint still requires Firebase and never receives a hosted ingress key', () => {
  for (const api of ['http://127.0.0.1:4001', 'http://10.0.2.2:4001']) {
    const config = parseEnvironment({ ...firebase, api, publishableKey: 'sb_publishable_fixture' }, true);
    assert.equal(config?.mode, 'cloud');
    assert.equal(config?.api, api + '/');
    assert.equal(config?.publishableKey, undefined);
    assert.equal(parseEnvironment({ api }, true), null);
    assert.equal(parseEnvironment({ ...firebase, api }, false), null);
  }
});

test('hosted Firebase sign-in requires a clean HTTPS URL and preserves the API path', () => {
  assert.equal(parseEnvironment({ ...firebase, api: 'https://fixture.invalid/functions/v1/api' }, false)?.api,
    'https://fixture.invalid/functions/v1/api/');
  for (const api of ['http://fixture.invalid', 'https://user:pass@fixture.invalid', 'https://fixture.invalid/?secret=x']) {
    assert.equal(parseEnvironment({ ...firebase, api }, true), null);
  }
});
