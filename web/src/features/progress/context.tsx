import { createProgressTransport, SyncContextChanged, SyncSignInRequired, syncProgress, type ApiRequester, type Entry } from '@levelmaxing/client-core';
import type { WeightMeasurement } from '@levelmaxing/contracts';
import { createContext, useContext, useEffect, useState, type PropsWithChildren } from 'react';
import type { Vault } from '../../platform/vault.ts';
import { createProgressStore } from './store.ts';

type Status = 'loading' | 'syncing' | 'saved' | 'offline' | 'repair' | 'signin' | 'unavailable';
type View = {
  entries: Entry[]; status: Status;
  record(weight: WeightMeasurement): Promise<void>;
  discard(id: string): Promise<void>;
  repair(): Promise<void>;
  retry(): void;
};
const missing = async () => { throw new Error('Weight storage is unavailable. Reopen Levelmaxing and try again.'); };
const initial: View = { entries: [], status: 'loading', record: missing, discard: missing, repair: missing, retry() {} };
const ProgressContext = createContext<View>(initial);
export const useProgress = () => useContext(ProgressContext);

export function ProgressBoundary({ request, vault, children }: PropsWithChildren<{ request: ApiRequester; vault: Vault }>) {
  const [view, setView] = useState<View>(initial);
  useEffect(() => {
    const lifetime = new AbortController();
    const { signal } = lifetime;
    const transport = createProgressTransport(request);
    let interval: number | undefined;
    let wake = () => {};
    void createProgressStore(vault).then(async store => {
      if (signal.aborted) return;
      let running: Promise<void> | undefined;
      let repairing = false;
      let status: Status = 'syncing';
      let entries: Entry[] = [];
      function publish(next: Status = status) {
        status = next;
        if (!signal.aborted) setView({ entries, status, record, discard, repair, retry });
      }
      async function refresh() {
        entries = await store.recent();
        publish();
      }
      async function sync() {
        publish('syncing');
        try {
          let result: 'drained' | 'continue' = 'continue';
          // Yield between bounded protocol waves, including a historic cold pull.
          while (result === 'continue' && !signal.aborted && !repairing) {
            result = await syncProgress(store, transport, signal);
            await refresh();
            if (result === 'continue') await new Promise(resolve => window.setTimeout(resolve, 30));
          }
          publish('saved');
        } catch (error) {
          publish(error instanceof SyncContextChanged ? 'repair' : error instanceof SyncSignInRequired ? 'signin' : 'offline');
        } finally { running = undefined; }
      }
      function retry() {
        if (!running && !repairing && !signal.aborted && status !== 'repair') running = sync();
      }
      async function record(weight: WeightMeasurement) {
        signal.throwIfAborted();
        await store.enqueue(crypto.randomUUID(), weight);
        await refresh();
        // An enqueue can land just after the current sync inspected its outbox.
        if (running) {
          const previous = running;
          void previous.then(retry);
        } else retry();
      }
      async function discard(id: string) { await store.discardReview(id); await refresh(); }
      async function repair() {
        if (status !== 'repair' || repairing) return;
        repairing = true;
        try {
          await running;
          signal.throwIfAborted();
          await store.repair();
          await refresh();
          publish('offline');
        } finally { repairing = false; }
        retry();
      }
      await refresh();
      if (signal.aborted) return;
      wake = retry;
      retry();
      interval = window.setInterval(() => { if (!document.hidden) retry(); }, 30_000);
    }).catch(() => { if (!signal.aborted) setView({ ...initial, status: 'unavailable' }); });
    const reconnect = () => wake();
    window.addEventListener('online', reconnect);
    window.addEventListener('focus', reconnect);
    return () => {
      lifetime.abort();
      window.clearInterval(interval);
      window.removeEventListener('online', reconnect);
      window.removeEventListener('focus', reconnect);
    };
  }, [request, vault]);
  return <ProgressContext.Provider value={view}>{children}</ProgressContext.Provider>;
}
