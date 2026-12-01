import {createHash, randomBytes, timingSafeEqual} from 'node:crypto';
import {createApp, type AppDependencies} from './app.ts';
import {createFirebaseTokenVerifier, type AccountIdentity} from './features/access/index.ts';
import {createCursorCodec, createMemorySyncStore} from './features/sync/index.ts';
import {createMemoryWorkspaceStore} from './features/workspace/index.ts';

const primary = 'bb9d5323-06ea-4924-81c5-ab2fab6f3a02';
const secondary = 'b4670b4f-55b6-4116-a87e-9cca3d60952e';
const operator = 'babf4584-b528-4080-8119-e9aea5cad647';
const tokenPattern = /^[A-Za-z0-9._~+/-]{32,256}$/;

type LocalOptions = {
  foodCatalog?: AppDependencies['foodCatalog'];
  allowedOrigin?: string;
  log?: AppDependencies['log'];
};
type LocalConfig = LocalOptions & {
  participantToken: string;
  secondParticipantToken?: string;
  operatorToken?: string;
};
const hash = (value: string) => createHash('sha256').update(value).digest();

export function createLocalApp(config: LocalConfig) {
  const credentials: {token: string; actor: AccountIdentity}[] = [
    {token: config.participantToken, actor: {accountId: primary, role: 'participant', assurance: 'aal1'}},
  ];
  if (config.secondParticipantToken !== undefined) credentials.push({
    token: config.secondParticipantToken, actor: {accountId: secondary, role: 'participant', assurance: 'aal1'},
  });
  if (config.operatorToken !== undefined) credentials.push({
    token: config.operatorToken, actor: {accountId: operator, role: 'operator', assurance: 'aal2'},
  });
  if (credentials.some(({token}) => !tokenPattern.test(token)) || new Set(credentials.map(({token}) => token)).size !== credentials.length) {
    throw new Error('Supply distinct local bearer tokens of at least 32 characters.');
  }
  const identities = credentials.map(({token, actor}) => ({digest: hash(token), actor}));
  return createMemoryApp(config, async token => {
    const digest = hash(token);
    const identity = identities.find(candidate => timingSafeEqual(candidate.digest, digest))?.actor;
    return identity && {...identity, authenticatedAt: Math.floor(Date.now() / 1_000)};
  });
}

export function createLocalFirebaseApp(config: LocalOptions & {firebaseProjectId: string; fetchKeys?: typeof fetch}) {
  const verify = createFirebaseTokenVerifier(config.firebaseProjectId, config.fetchKeys ?? fetch, {requireAuthenticatedRole: false});
  const app = createMemoryApp(config, async (token, signal) => {
    const verified = await verify(token, signal);
    if (!verified || (verified.provider !== 'password' && verified.provider !== 'google.com')) return;
    // Namespace the stable UUID to this local store and Firebase project.
    const digest = hash(JSON.stringify(['levelmaxing-local-firebase', config.firebaseProjectId, verified.uid]));
    digest[6] = (digest[6]! & 0x0f) | 0x80;
    digest[8] = (digest[8]! & 0x3f) | 0x80;
    const hex = digest.subarray(0, 16).toString('hex');
    const accountId = [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
    return {accountId, role: 'participant', assurance: verified.assurance, authenticatedAt: verified.authenticatedAt};
  });
  return async (request: Request) => {
    const response = await app(request);
    if (request.method === 'GET' && new URL(request.url).pathname === '/healthz' && response.ok) {
      response.headers.set('X-Levelmaxing-Firebase-Project', config.firebaseProjectId);
    }
    return response;
  };
}

function createMemoryApp(config: LocalOptions, verifyIdentity: AppDependencies['verifyIdentity']) {
  const workspaceStore = createMemoryWorkspaceStore();
  return createApp({
    ...(config.foodCatalog ? {foodCatalog: config.foodCatalog} : {}),
    verifyIdentity,
    syncStore: createMemorySyncStore(),
    workspaceStore,
    historyStore: workspaceStore,
    cursorCodec: createCursorCodec(randomBytes(32).toString('hex')),
    allowedOrigin: config.allowedOrigin ?? 'http://localhost:5173',
    ...(config.log === undefined ? {} : {log: config.log}),
  });
}
