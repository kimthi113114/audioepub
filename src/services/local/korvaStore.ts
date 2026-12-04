/**
 * Persistent storage for the KorvaTTS model files (about 380 MB).
 * IndexedDB, in chunks: the app already keeps book files as Blobs there, so it is known to work in the iOS
 * WebView (OPFS and the Cache API are unverified inside capacitor://localhost). A separate database keeps
 * the model out of the books schema (Dexie).
 */

export interface KorvaFileRecord {
  path: string;
  size: number; // expected total bytes
  bytes: number; // bytes stored so far (resume point)
  index: number; // number of chunk records stored
  complete: boolean;
}

export interface KorvaFileStore {
  list(): Promise<KorvaFileRecord[]>;
  get(path: string): Promise<KorvaFileRecord | undefined>;
  /** Append bytes to a file (creating its record on the first call). */
  append(path: string, size: number, chunk: Uint8Array): Promise<void>;
  markComplete(path: string): Promise<void>;
  /** Whole file as one ArrayBuffer (throws if it is not complete). Fine for small files; large ones should stay native. */
  read(path: string): Promise<ArrayBuffer>;
  /** SHA-256 (hex) of a complete file, or null when it cannot be computed here. */
  sha256(path: string): Promise<string | null>;
  /**
   * Optional: let the platform fetch bytes [start, end] of `url` straight into the file, with no copy through
   * JavaScript (the native store does this). Returns the number of bytes added.
   */
  appendFromUrl?(path: string, size: number, url: string, start: number, end: number): Promise<number>;
  remove(path: string): Promise<void>;
  clear(): Promise<void>;
}

const DB_NAME = 'audioepub-korva';
const FILES = 'files';
const CHUNKS = 'chunks';

const reqToPromise = <T>(req: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

const txDone = (tx: IDBTransaction): Promise<void> =>
  new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });

export const createIdbKorvaStore = async (dbName = DB_NAME): Promise<KorvaFileStore> => {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open(dbName, 1);
    open.onupgradeneeded = () => {
      open.result.createObjectStore(FILES, { keyPath: 'path' });
      open.result.createObjectStore(CHUNKS, { keyPath: ['path', 'index'] });
    };
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });

  const get = async (path: string): Promise<KorvaFileRecord | undefined> =>
    reqToPromise(db.transaction(FILES).objectStore(FILES).get(path));

  const readFile = async (path: string): Promise<ArrayBuffer> => {
    const record = await get(path);
    if (!record?.complete) throw new Error(`${path} is not downloaded`);
    const store = db.transaction(CHUNKS).objectStore(CHUNKS);
    const blobs: Blob[] = [];
    for (let i = 0; i < record.index; i++) {
      const row = await reqToPromise<{ blob: Blob }>(store.get([path, i]));
      if (!row) throw new Error(`${path}: chunk ${i} is missing`);
      blobs.push(row.blob);
    }
    return new Blob(blobs).arrayBuffer();
  };

  return {
    list: () => reqToPromise(db.transaction(FILES).objectStore(FILES).getAll()),
    get,

    async append(path, size, chunk) {
      const existing = await get(path);
      if (existing?.complete) throw new Error(`${path} is already complete`);
      const index = existing?.index ?? 0;
      const tx = db.transaction([FILES, CHUNKS], 'readwrite');
      tx.objectStore(CHUNKS).put({ path, index, blob: new Blob([chunk as BlobPart]) });
      tx.objectStore(FILES).put({ path, size, bytes: (existing?.bytes ?? 0) + chunk.byteLength, index: index + 1, complete: false });
      await txDone(tx);
    },

    async markComplete(path) {
      const record = await get(path);
      if (!record) throw new Error(`${path} has no data`);
      const tx = db.transaction(FILES, 'readwrite');
      tx.objectStore(FILES).put({ ...record, complete: true });
      await txDone(tx);
    },

    read: readFile,

    async sha256(path) {
      if (!globalThis.crypto?.subtle) return null;
      const digest = await crypto.subtle.digest('SHA-256', await readFile(path));
      return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
    },

    async remove(path) {
      const record = await get(path);
      const tx = db.transaction([FILES, CHUNKS], 'readwrite');
      const chunks = tx.objectStore(CHUNKS);
      for (let i = 0; i < (record?.index ?? 0); i++) chunks.delete([path, i]);
      tx.objectStore(FILES).delete(path);
      await txDone(tx);
    },

    async clear() {
      const tx = db.transaction([FILES, CHUNKS], 'readwrite');
      tx.objectStore(FILES).clear();
      tx.objectStore(CHUNKS).clear();
      await txDone(tx);
    },
  };
};
