const databaseName = 'levelmaxing-participant-v1';
const table = 'entries';
const utf8 = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });

type Envelope = { v: 1; iv: Uint8Array<ArrayBuffer>; bytes: ArrayBuffer };
export type Vault = {
  read(key: string): Promise<unknown | null>;
  write(key: string, input: unknown): Promise<void>;
  remove(key: string): Promise<void>;
  close(): Promise<void>;
};

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(table);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new Error('Browser storage could not be opened.'));
  });
}

function transaction<T>(database: IDBDatabase, mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    const tx = database.transaction(table, mode, mode === 'readwrite' ? { durability: 'strict' } : undefined);
    const request = run(tx.objectStore(table));
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = () => reject(new Error('Browser storage operation failed. Check available storage and try again.'));
  });
}

async function accountVault(scope: string, makeRelease: () => void, signal: AbortSignal): Promise<Vault> {
  const db = await openDatabase();
  let closed = false;
  let tail: Promise<unknown> = Promise.resolve();
  function serial<T>(work: () => Promise<T>) {
    if (closed || signal.aborted) return Promise.reject(new Error('This browser session has closed.'));
    const result = tail.then(work);
    tail = result.catch(() => undefined);
    return result;
  }
  const keyId = scope + '/key';
  let key: CryptoKey;
  try {
    signal.throwIfAborted();
    const stored = await transaction(db, 'readonly', store => store.get(keyId)) as CryptoKey | undefined;
    if (stored !== undefined) {
      if (!(stored instanceof CryptoKey) || stored.algorithm.name !== 'AES-GCM' || stored.extractable) {
        throw new Error('The saved browser encryption key could not be read.');
      }
      key = stored;
    } else {
      key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
      await transaction(db, 'readwrite', store => store.add(key, keyId));
    }
    signal.throwIfAborted();
  } catch (error) {
    db.close();
    throw error;
  }
  const close = async () => {
    if (closed) return;
    closed = true;
    await tail;
    db.close();
    makeRelease();
  };
  signal.addEventListener('abort', () => { void close(); }, { once: true });
  db.onversionchange = () => { void close(); };

  return {
    read: name => serial(async () => {
      const id = scope + '/data/' + name;
      const row = await transaction(db, 'readonly', store => store.get(id)) as Envelope | undefined;
      if (row === undefined) return null;
      if (row.v !== 1 || !(row.iv instanceof Uint8Array) || row.iv.byteLength !== 12 ||
          !(row.bytes instanceof ArrayBuffer)) throw new Error('The saved browser record could not be read.');
      const data = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: row.iv, additionalData: utf8.encode(id) }, key, row.bytes);
      return JSON.parse(decoder.decode(data)) as unknown;
    }),
    write: (name, input) => serial(async () => {
      const id = scope + '/data/' + name;
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const bytes = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: utf8.encode(id) }, key,
        utf8.encode(JSON.stringify(input)));
      await transaction(db, 'readwrite', store => store.put({ v: 1, iv, bytes } satisfies Envelope, id));
    }),
    remove: name => serial(async () => {
      await transaction(db, 'readwrite', store => store.delete(scope + '/data/' + name));
    }),
    close,
  };
}

export async function openVault(scope: string, signal: AbortSignal) {
  if (!isSecureContext || !crypto.subtle || !navigator.locks || !globalThis.indexedDB) {
    throw new Error('Open Levelmaxing in a current browser over HTTPS to use secure account storage.');
  }
  const digest = await crypto.subtle.digest('SHA-256', utf8.encode(scope));
  const namespace = Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, '0')).join('');
  return new Promise<Vault>((resolve, reject) => {
    const lock = navigator.locks.request(databaseName + '/' + namespace, { ifAvailable: true }, async lease => {
      if (!lease) throw new Error('Levelmaxing is already open for this account in another tab. Close that tab, then retry.');
      signal.throwIfAborted();
      let release!: () => void;
      const held = new Promise<void>(done => { release = done; });
      resolve(await accountVault(namespace, release, signal));
      await held;
    });
    void lock.catch(reject);
  });
}
