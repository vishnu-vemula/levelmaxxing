import type { Entry, PendingMeasurement, ProgressStore } from '@levelmaxing/client-core';
import { MAX_CURSOR_CHARS, isUuid, objectValue, parseDeviceRegistration, parseWeightMeasurement, type DeviceRegistration, type WeightMeasurement } from '@levelmaxing/contracts';
import type { Vault } from '../../platform/vault.ts';

const recentLimit = 30;
const outboxLimit = 500;
const key = 'progress';
type LocalWeight = WeightMeasurement & { id: string; seq: number | null; state: 'pending' | 'review' };
type Confirmed = WeightMeasurement & { id: string };
type State = {
  v: 1; deviceId: string; device: DeviceRegistration | null; cursor: string | null;
  nextSequence: number; outbox: LocalWeight[]; confirmed: Confirmed[];
};

function empty(): State {
  return { v: 1, deviceId: crypto.randomUUID(), device: null, cursor: null, nextSequence: 1, outbox: [], confirmed: [] };
}
function decodeWeight(input: unknown): Confirmed | undefined {
  const row = objectValue(input);
  const measurement = parseWeightMeasurement(row && { grams: row.grams, measuredOn: row.measuredOn });
  if (row && isUuid(row.id) && measurement) return { ...measurement, id: row.id };
}
function decode(input: unknown): State {
  const row = objectValue(input);
  const device = row?.device === null ? null : parseDeviceRegistration(row?.device);
  const sequence = row?.nextSequence;
  if (!row || row.v !== 1 || !isUuid(row.deviceId) || device === undefined ||
      (device && device.deviceId !== row.deviceId) ||
      !(row.cursor === null || (device && typeof row.cursor === 'string' && /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(row.cursor) && row.cursor.length <= MAX_CURSOR_CHARS)) ||
      typeof sequence !== 'number' || !Number.isSafeInteger(sequence) || sequence < 1 ||
      !Array.isArray(row.outbox) || row.outbox.length > outboxLimit ||
      !Array.isArray(row.confirmed) || row.confirmed.length > recentLimit) throw new Error('The saved weight log could not be read.');
  const outbox = row.outbox.map((input: unknown): LocalWeight => {
    const weight = decodeWeight(input);
    const item = objectValue(input);
    if (!weight || !item || (item.state !== 'pending' && item.state !== 'review') ||
        !(item.seq === null || (typeof item.seq === 'number' && Number.isSafeInteger(item.seq) && item.seq > 0 && item.seq < sequence))) {
      throw new Error('The saved weight outbox could not be read.');
    }
    return { ...weight, state: item.state, seq: item.seq };
  });
  const confirmed = row.confirmed.map((input: unknown) => {
    const weight = decodeWeight(input);
    if (!weight) throw new Error('The saved weight log could not be read.');
    return weight;
  });
  if (new Set(outbox.map(item => item.id)).size !== outbox.length ||
      new Set(confirmed.map(item => item.id)).size !== confirmed.length ||
      outbox.filter(item => item.state === 'pending' && item.seq !== null).length > 1) {
    throw new Error('The saved weight outbox could not be read.');
  }
  return { v: 1, deviceId: row.deviceId, device, cursor: row.cursor, nextSequence: sequence, outbox, confirmed };
}

function newestFirst(left: Confirmed, right: Confirmed) {
  return right.measuredOn.localeCompare(left.measuredOn) || right.id.localeCompare(left.id);
}

function recentConfirmed(existing: Confirmed[], added: readonly Confirmed[]) {
  const byId = new Map(existing.map(entry => [entry.id, entry]));
  for (const entry of added) if (!byId.has(entry.id)) byId.set(entry.id, entry);
  return [...byId.values()].sort(newestFirst).slice(0, recentLimit);
}

export async function createProgressStore(vault: Pick<Vault, 'read' | 'write'>): Promise<ProgressStore & { repair(): Promise<void>; discardReview(id: string): Promise<void> }> {
  const prior = await vault.read(key);
  let state = prior === null ? empty() : decode(prior);
  if (prior === null) await vault.write(key, state);
  let tail: Promise<unknown> = Promise.resolve();
  function serialize<T>(work: () => Promise<T> | T) {
    const result = tail.then(work);
    tail = result.catch(() => undefined);
    return result;
  }
  async function persist(next: State) {
    await vault.write(key, next);
    state = next;
  }
  function terminal(entry: PendingMeasurement, applied: boolean) {
    return serialize(async () => {
      const current = state.outbox.find(item => item.id === entry.id && item.seq === entry.seq && item.state === 'pending');
      if (!current) return;
      const { id, grams, measuredOn } = current;
      const outbox = applied ? state.outbox.filter(item => item !== current) :
        state.outbox.map(item => item === current ? { ...item, seq: null, state: 'review' as const } : item);
      const confirmed = applied ? recentConfirmed(state.confirmed, [{ id, grams, measuredOn }]) : state.confirmed;
      await persist({ ...state, outbox, confirmed });
    });
  }
  return {
    context: () => serialize(() => ({ deviceId: state.deviceId, device: state.device, cursor: state.cursor })),
    bind: device => serialize(async () => {
      if (device.deviceId !== state.deviceId) throw new Error('The weight sync context changed.');
      if (!state.device) await persist({ ...state, device });
    }),
    enqueue: (id, weight) => serialize(async () => {
      if (state.outbox.length >= outboxLimit) throw new Error('Sync or review existing weight entries before adding more.');
      if (!isUuid(id) || !parseWeightMeasurement(weight) || state.outbox.some(item => item.id === id)) throw new Error('Invalid weight entry.');
      await persist({ ...state, outbox: [...state.outbox, { ...weight, id, state: 'pending', seq: null }] });
    }),
    next: () => serialize(async () => {
      const entry = state.outbox.find(item => item.state === 'pending');
      if (!entry) return null;
      const seq = entry.seq ?? state.nextSequence;
      if (entry.seq === null) await persist({
        ...state, nextSequence: seq + 1,
        outbox: state.outbox.map(item => item === entry ? { ...item, seq } : item),
      });
      return { id: entry.id, grams: entry.grams, measuredOn: entry.measuredOn, seq };
    }),
    acknowledge: entry => terminal(entry, true),
    needsReview: entry => terminal(entry, false),
    apply: page => serialize(async () => {
      const added = page.groups.flatMap(group => group.items.map(item => ({ id: item.id, ...item.view })));
      if (page.nextCursor === state.cursor && added.length === 0) return;
      const confirmed = recentConfirmed(state.confirmed, added);
      const pulled = new Map(added.map(item => [item.id, item]));
      const outbox = state.outbox.filter(item => {
        const match = pulled.get(item.id);
        return item.state !== 'review' || !match || match.grams !== item.grams || match.measuredOn !== item.measuredOn;
      });
      await persist({ ...state, cursor: page.nextCursor, confirmed, outbox });
    }),
    recent: () => serialize(() => {
      const entries = new Map<string, Entry>();
      for (const item of state.outbox) entries.set(item.id, { id: item.id, grams: item.grams, measuredOn: item.measuredOn, state: item.state });
      for (const item of state.confirmed) if (!entries.has(item.id)) entries.set(item.id, { ...item, state: 'confirmed' });
      const sorted = [...entries.values()].sort(newestFirst);
      return [...sorted.filter(item => item.state !== 'confirmed'), ...sorted.filter(item => item.state === 'confirmed').slice(0, recentLimit)].sort(newestFirst);
    }),
    close: async () => { await tail; },
    repair: () => serialize(() => persist({ ...empty(), outbox: state.outbox.map(item => ({ ...item, seq: null, state: 'review' })) })),
    discardReview: id => serialize(() => persist({ ...state, outbox: state.outbox.filter(item => item.id !== id || item.state !== 'review') })),
  };
}
