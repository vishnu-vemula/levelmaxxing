import { ApiFailure, createApiRequester, type ApiRequester } from '@levelmaxing/client-core';
import { parseSessionResponse } from '@levelmaxing/contracts';
import type { WebConfig } from '../../platform/config.ts';

type Confirmation = { method: 'password'; run(password: string): Promise<void> } |
  { method: 'google'; run(): Promise<void> };

export type Credential = {
  token(force?: boolean): Promise<string>;
  confirm?: Confirmation;
};
export type Account = {
  scope: string;
  request: ApiRequester;
  confirm?: Credential['confirm'];
};
function denied(error: unknown) {
  if (error instanceof ApiFailure) return error.status === 401 || error.code === 'participant_required';
  return typeof error === 'object' && error !== null && 'code' in error &&
    (error.code === 'auth/user-disabled' || error.code === 'auth/user-token-expired' || error.code === 'auth/invalid-user-token');
}

export async function bindAccount(config: WebConfig, credential: Credential, lifetime: AbortSignal, {
  deniedSession = () => {}, fetcher = fetch,
}: { deniedSession?: () => void; fetcher?: typeof fetch } = {}): Promise<Account> {
  let bound = false;
  const request: ApiRequester = async (route, decode, signal, payload) => {
    const active = signal ? AbortSignal.any([signal, lifetime]) : lifetime;
    const send = async (force = false) => {
      active.throwIfAborted();
      const token = await credential.token(force);
      active.throwIfAborted();
      return createApiRequester(config.apiBase, token, undefined, (url, options) => fetcher(url, {
        ...options, credentials: 'omit', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer',
      }))(route, decode, active, payload);
    };
    try {
      try { return await send(); }
      catch (error) {
        if (!(error instanceof ApiFailure) || error.status !== 401) throw error;
        return await send(true);
      }
    } catch (error) {
      if (bound && !active.aborted && denied(error)) deniedSession();
      throw error;
    }
  };
  const { accountId } = await request('v1/session', parseSessionResponse);
  lifetime.throwIfAborted();
  bound = true;
  return { scope: config.storageScope + '/' + accountId, request, confirm: credential.confirm };
}
