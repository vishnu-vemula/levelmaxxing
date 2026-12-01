import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import {
  ApiFailure, copyFoodLogs, createHistoryApi, createLibraryTransport, createPendingHistoryStore, createProgressTransport, createWorkspaceTransport,
  decodeReplica, emptyProfile, emptyReplica, emptyTraining, finishWorkout, getAccountExportPage, getArchiveExportPage,
  makeProgram, prepareHistoryCommand, saveProgram, setWorkoutLog, startWorkout, starterRoutines, syncProgress,
  updateCheckIn, WorkspaceController, type Replica,
} from '@levelmaxing/client-core';
import { parseSessionResponse, WORKSPACE_HISTORY_BODY_MAX, WORKSPACE_HISTORY_MOVE_MAX, type FoodLog, type NutritionData, type WorkspaceSection } from '@levelmaxing/contracts';
import { createLocalApp } from '../backend/src/local.ts';
import { bindAccount } from '../web/src/features/session/account.ts';
import { createProgressStore } from '../web/src/features/progress/store.ts';
import { readConfig } from '../web/src/platform/config.ts';

const measure = { grams: 80_125, measuredOn: '2026-11-28' };
const firebaseSettings = { VITE_FIREBASE_API_KEY: 'fixture', VITE_FIREBASE_PROJECT_ID: 'fixture-project',
  VITE_FIREBASE_APP_ID: 'fixture-app' };
const local = readConfig({ ...firebaseSettings, DEV: true }, new URL('http://127.0.0.1:5174/'));
const deployed = readConfig(firebaseSettings, new URL('https://participant.example/'));
const id = () => crypto.randomUUID();
const secret = () => randomBytes(32).toString('hex');

async function until(check: () => boolean) {
  for (let turn = 0; turn < 100; turn++) {
    if (check()) return;
    await delay(5);
  }
  throw new Error('Participant workspace did not reach the expected state.');
}

function syntheticApi() {
  const participantToken = secret();
  const secondParticipantToken = secret();
  const operatorToken = secret();
  const handler = createLocalApp({ participantToken, secondParticipantToken, operatorToken });
  const fetcher: typeof fetch = async (input, options) => {
    const logical = new Request(input, options);
    const url = new URL(logical.url);
    assert.ok(url.pathname.startsWith('/api/'));
    url.pathname = url.pathname.slice(4);
    return handler(new Request(url, logical));
  };
  return { participantToken, secondParticipantToken, operatorToken, fetcher };
}
const credentials = (value: string) => ({ token: async () => value });

test('Web requires Firebase and confines plain HTTP to loopback development', () => {
  assert.throws(() => readConfig({ DEV: true, VITE_LEVELMAXING_AUTH_MODE: 'local' }, new URL('http://127.0.0.1:5174/')), /Firebase/);
  assert.deepEqual(readConfig({ ...firebaseSettings, DEV: true, VITE_LEVELMAXING_AUTH_MODE: 'local' },
    new URL('http://127.0.0.1:5174/')), local);
  assert.throws(() => readConfig({ VITE_FIREBASE_API_KEY: 'key', VITE_FIREBASE_PROJECT_ID: 'project',
    VITE_FIREBASE_APP_ID: 'app' }, new URL('http://participant.example/')), /HTTPS/);
  assert.equal(deployed.apiBase, 'https://participant.example/api/');
});

test('Participant binding denies invalid and operator identities, refreshes Firebase once and fences definitive auth loss', async () => {
  const fixture = syntheticApi();
  const lifetime = new AbortController();
  await assert.rejects(bindAccount(local, credentials(secret()), lifetime.signal, fixture),
    (error: unknown) => error instanceof ApiFailure && error.status === 401);
  await assert.rejects(bindAccount(local, credentials(fixture.operatorToken), lifetime.signal, fixture),
    (error: unknown) => error instanceof ApiFailure && error.code === 'participant_required');

  let renewals = 0;
  let usable = true;
  let denied = 0;
  const account = await bindAccount(deployed, { async token(force) {
    if (force) renewals++;
    return force && usable ? fixture.participantToken : 'invalid';
  } }, lifetime.signal, {
    deniedSession: () => { denied++; lifetime.abort(); },
    fetcher(input, options) {
      assert.equal(options?.credentials, 'omit');
      assert.equal(options?.redirect, 'error');
      assert.equal(options?.cache, 'no-store');
      return fixture.fetcher(input, options);
    },
  });
  assert.equal(renewals, 1);
  usable = false;
  await assert.rejects(account.request('v1/session', parseSessionResponse));
  assert.equal(denied, 1);
  await assert.rejects(account.request('v1/session', parseSessionResponse), { name: 'AbortError' });
  assert.equal(renewals, 2);
});

test('Browser participant journey preserves checked bytes after receipt loss, syncs core records and isolates accounts', async () => {
  const fixture = syntheticApi();
  const lost: string[] = [];
  let loseNextProfileResponse = true;
  const account = await bindAccount(local, credentials(fixture.participantToken), new AbortController().signal, {
    async fetcher(input, options) {
      const request = new Request(input, options);
      const response = await fixture.fetcher(input, options);
      if (new URL(request.url).pathname.endsWith('workspace/save-checked')) {
        const payload = await request.text();
        if (JSON.parse(payload).command.section === 'profile') {
          lost.push(payload);
          if (loseNextProfileResponse) {
            loseNextProfileResponse = false;
            assert.equal(response.status, 200);
            throw new TypeError('Synthetic response loss');
          }
        }
      }
      return response;
    },
  });
  const other = await bindAccount(local, credentials(fixture.secondParticipantToken), new AbortController().signal, fixture);
  assert.notEqual(account.scope, other.scope);
  const disk = new Map<WorkspaceSection, unknown>();
  const store = async () => ({
    async read(section: WorkspaceSection): Promise<Replica> {
      const data = disk.get(section);
      if (!data) return emptyReplica;
      return decodeReplica(section, structuredClone(data))!;
    },
    async write(section: WorkspaceSection, replica: Replica) { disk.set(section, structuredClone(replica)); },
    async close() {},
  });
  let controller = new WorkspaceController(id);
  try {
    controller.connect(createWorkspaceTransport(account.request));
    await controller.start(store);
    await until(() => controller.view('profile').status === 'saved');
    const profile = { ...emptyProfile, name: 'Synthetic Participant', goal: 'Get stronger', experience: 'Beginner',
      weekdays: ['Mon'], equipment: ['Dumbbells'], minutes: 45, onboarded: true };
    await controller.save('profile', profile, null);
    await until(() => controller.view('profile').status === 'offline');
    await controller.close();
    controller = new WorkspaceController(id);
    controller.connect(createWorkspaceTransport(account.request));
    await controller.start(store);
    await until(() => controller.view('profile').status === 'saved');
    assert.equal(lost.length, 2);
    assert.equal(lost[0], lost[1]);
    assert.equal(controller.view('profile').replica.base.version, 1);

    const program = makeProgram(id, starterRoutines[0]);
    const workoutId = id();
    let training = startWorkout(saveProgram(emptyTraining, program), program.id, program.days[0].id, workoutId, Date.now());
    training = setWorkoutLog(training, program.days[0].exercises[0].id, { id: id(), reps: 8, grams: 10_000 }, Date.now());
    training = finishWorkout(training, workoutId, Date.now());
    const food: FoodLog = { id: id(), name: 'Fixture lunch', date: '2026-11-28', meal: 'Lunch', quantity: 1,
      unit: 'serving', macros: { calories: 300, carbs: 20, protein: 26, fat: 14 }, source: 'Manual entry' };
    const original: NutritionData = {
      meals: [food],
      recipes: [{ id: id(), name: 'Fixture recipe', servings: 2,
        ingredients: [{ id: id(), name: 'Fixture ingredient', amount: '100 g', macros: food.macros }] }],
      groceries: [{ id: id(), name: 'Fixture ingredient', amount: '100 g', checked: true, priceCents: 3050, store: 'Fixture shop' }],
    };
    const nutrition = copyFoodLogs(original, [food], { date: '2026-11-29', meal: 'Dinner' }, id)!;
    await Promise.all([
      controller.save('training', training, null),
      controller.save('nutrition', nutrition, null),
      controller.save('journal', updateCheckIn({ checkIns: [], activities: [], bookmarks: [] }, {
        id: id(), date: '2026-11-28', energy: 4, hunger: 3, sleep: 7.5, note: 'Synthetic check-in',
      }), null),
    ]);
    await until(() => (['training', 'nutrition', 'journal'] as const).every(section => controller.view(section).status === 'saved'));
    const reading = createWorkspaceTransport(account.request);
    const abort = new AbortController().signal;
    assert.deepEqual((await reading.read('training', abort)).value, training);
    assert.equal((await createWorkspaceTransport(other.request).read('nutrition', abort)).value, null);
    const history = createHistoryApi(account.request);
    const archived = prepareHistoryCommand('archive', 'meals', [{ id: food.id, date: food.date, value: food }],
      id(), await history.activeSnapshot('meals', abort))!;
    assert.equal((await history.move(archived, abort)).outcome, 'applied');
    assert.equal((await history.move(archived, abort)).outcome, 'applied');
    const archive = await history.archivePage('meals', null, abort);
    assert.deepEqual(archive.rows.map(row => row.id), [food.id]);
    assert.equal((await getArchiveExportPage(account.request, 'meals', null, abort)).rows.length, 1);
    const restore = prepareHistoryCommand('restore', 'meals', archive.rows, id(), await history.activeSnapshot('meals', abort))!;
    assert.equal((await history.move(restore, abort)).outcome, 'applied');
    assert.equal((await history.archivePage('meals', null, abort)).rows.length, 0);
    const guide = createLibraryTransport(account.request);
    const page = await guide.list({}, abort);
    assert.ok(page.cards.length);
    const guideId = page.cards[0].id;
    assert.equal((await guide.detail(guideId, abort)).guide.id, guideId);
    const { value: journal } = await reading.read('journal', abort);
    assert.ok(journal && 'checkIns' in journal);
    await controller.save('journal', { ...journal, bookmarks: [guideId] }, journal);
    await until(() => controller.view('journal').status === 'saved');

    let receipt: string | undefined;
    const weight = await createProgressStore({
      read: async () => receipt === undefined ? null : JSON.parse(receipt),
      write: async (_key, value) => { receipt = JSON.stringify(value); },
    });
    await weight.enqueue(id(), measure);
    assert.equal(await syncProgress(weight, createProgressTransport(account.request)), 'drained');
    assert.equal((await weight.recent())[0]?.state, 'confirmed');
    const exported = await getAccountExportPage(account.request, null, abort);
    assert.equal(exported.workspace?.profile.value?.name, profile.name);
    assert.deepEqual(exported.workspace?.nutrition.value?.recipes, original.recipes);
    assert.deepEqual(exported.workspace?.nutrition.value?.groceries, original.groceries);
    assert.deepEqual(exported.workspace?.journal.value?.bookmarks, [guideId]);
    assert.equal(exported.weight.groups[0].items[0].view.grams, measure.grams);
    const isolated = await getAccountExportPage(other.request, null, abort);
    assert.equal(isolated.workspace?.profile.value, null);
    assert.deepEqual(isolated.weight.groups, []);
  } finally { await controller.close(); }
});

test('Browser weight recovery replays the same allocated sequence after reload and reconciles a repaired committed ID', async () => {
  const fixture = syntheticApi();
  const account = await bindAccount(local, credentials(fixture.participantToken), new AbortController().signal, fixture);
  const transport = createProgressTransport(account.request);
  const attempts: string[] = [];
  let failed = true;
  const lossy = { ...transport, async push(...args: Parameters<typeof transport.push>) {
    attempts.push(JSON.stringify(args[0]));
    const result = await transport.push(...args);
    if (failed) { failed = false; throw new TypeError('Synthetic lost response'); }
    return result;
  } };
  let saved: string | null = null;
  const disk = {
    read: async () => saved === null ? null : JSON.parse(saved),
    write: async (_key: string, value: unknown) => { saved = JSON.stringify(value); },
  };
  let store = await createProgressStore(disk);
  const first = id();
  await store.enqueue(first, measure);
  await assert.rejects(syncProgress(store, lossy), /lost response/);
  store = await createProgressStore(disk);
  assert.equal((await store.recent())[0]?.state, 'pending');
  await syncProgress(store, lossy);
  assert.equal(attempts[0], attempts[1]);
  assert.equal((await store.recent())[0]?.state, 'confirmed');

  failed = true;
  const second = id();
  const uncertain = id();
  await store.enqueue(second, { ...measure, measuredOn: '2026-11-27' });
  await assert.rejects(syncProgress(store, lossy), /lost response/);
  await store.enqueue(uncertain, { ...measure, measuredOn: '2026-11-26' });
  await store.repair();
  await syncProgress(store, transport);
  const rows = await store.recent();
  assert.equal(rows.find(row => row.id === second)?.state, 'confirmed');
  assert.equal(rows.find(row => row.id === uncertain)?.state, 'review');
  assert.equal(rows.filter(row => row.id === first).length, 1);
});

test('Browser archive stores a full restore batch and retains the native storage budget', async () => {
  const entries = new Map<string, string>();
  const storage = {
    read: async (key: string) => entries.get(key) ?? null,
    write: async (key: string, value: string) => { entries.set(key, value); },
    remove: async (key: string) => { entries.delete(key); },
  };
  const ids = Array.from({ length: WORKSPACE_HISTORY_MOVE_MAX }, () => id());
  const move = { action: 'restore', kind: 'meals', ids, recordTags: ids.map(() => 'a'.repeat(64)),
    operationId: id(), expectVersion: 1, known: 'b'.repeat(64) } as const;
  const native = createPendingHistoryStore(async () => 'fixture-native', 'meals', storage);
  const web = createPendingHistoryStore(async () => 'fixture-web', 'meals', storage, WORKSPACE_HISTORY_BODY_MAX);
  assert.ok(JSON.stringify(move).length > 2048);
  await assert.rejects(native.stage(move), /fewer records/);
  await web.stage(move);
  assert.deepEqual(await web.load(), move);
});
