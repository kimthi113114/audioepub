/**
 * Downloads the KorvaTTS model files into a KorvaFileStore: sequentially, in ranged chunks, resumable, with the
 * size and SHA-256 of every file checked against korvaManifest.ts.
 *
 * Inside the iOS app the fetcher must be the native HTTP client (CapacitorHttp): Hugging Face only allows
 * cross-origin calls from https://huggingface.co, so a WebView fetch from capacitor://localhost is blocked.
 * CapacitorHttp ships with @capacitor/core, so this needs no new native code.
 */
import { KORVA_FILES, KORVA_TOTAL_BYTES, type KorvaFileInfo } from './korvaManifest.ts';
import type { KorvaFileStore } from './korvaStore.ts';

export interface KorvaDownloadProgress {
  path: string;
  fileIndex: number;
  fileCount: number;
  receivedBytes: number; // across all files
  totalBytes: number;
}

/** Returns bytes [start, end] (inclusive) of `url`. May return fewer bytes only at the end of the file. */
export type RangeFetcher = (url: string, start: number, end: number, signal?: AbortSignal) => Promise<Uint8Array>;

export const NATIVE_CHUNK_BYTES = 4 * 1024 * 1024; // base64 over the Capacitor bridge: keep each message small
export const WEB_CHUNK_BYTES = 16 * 1024 * 1024;

export const fetchRangeWithFetch: RangeFetcher = async (url, start, end, signal) => {
  const res = await fetch(url, { headers: { Range: `bytes=${start}-${end}` }, signal });
  if (res.status !== 206 && !(res.status === 200 && start === 0)) throw new Error(`HTTP ${res.status} for ${url}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  // A server that ignores Range answers 200 with the whole file: slice what we asked for
  return res.status === 200 ? bytes.subarray(start, end + 1) : bytes;
};

const base64ToBytes = (b64: string): Uint8Array => {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};

/** Native HTTP (no CORS). `http` is CapacitorHttp from @capacitor/core. */
export const makeNativeRangeFetcher =
  (http: {
    get(options: { url: string; headers?: Record<string, string>; responseType?: string; readTimeout?: number; connectTimeout?: number }): Promise<{ status: number; data: unknown }>;
  }): RangeFetcher =>
  async (url, start, end) => {
    const res = await http.get({
      url,
      headers: { Range: `bytes=${start}-${end}` },
      responseType: 'blob', // base64 string
      connectTimeout: 20000,
      readTimeout: 60000,
    });
    if (res.status !== 206 && !(res.status === 200 && start === 0)) throw new Error(`HTTP ${res.status} for ${url}`);
    if (typeof res.data !== 'string') throw new Error('Unexpected response body');
    return base64ToBytes(res.data);
  };

export interface KorvaDownloadOptions {
  baseUrl: string;
  fetcher: RangeFetcher;
  chunkBytes?: number;
  onProgress?: (p: KorvaDownloadProgress) => void;
  signal?: AbortSignal;
  files?: KorvaFileInfo[];
}

/** Which files are complete in the store (size must match the manifest). */
export const missingKorvaFiles = async (store: KorvaFileStore, files: KorvaFileInfo[] = KORVA_FILES): Promise<KorvaFileInfo[]> => {
  const records = new Map((await store.list()).map((r) => [r.path, r]));
  return files.filter((f) => {
    const r = records.get(f.path);
    return !(r && r.complete && r.bytes === f.size);
  });
};

export const downloadKorvaModel = async (store: KorvaFileStore, options: KorvaDownloadOptions): Promise<void> => {
  const files = options.files ?? KORVA_FILES;
  const total = files === KORVA_FILES ? KORVA_TOTAL_BYTES : files.reduce((s, f) => s + f.size, 0);
  const chunkBytes = options.chunkBytes ?? WEB_CHUNK_BYTES;
  const todo = new Set((await missingKorvaFiles(store, files)).map((f) => f.path));
  let received = files.filter((f) => !todo.has(f.path)).reduce((s, f) => s + f.size, 0);

  for (let fileIndex = 0; fileIndex < files.length; fileIndex++) {
    const file = files[fileIndex];
    if (!todo.has(file.path)) continue;
    const report = () =>
      options.onProgress?.({ path: file.path, fileIndex, fileCount: files.length, receivedBytes: received, totalBytes: total });

    let record = await store.get(file.path);
    if (record && (record.complete || record.bytes > file.size)) {
      await store.remove(file.path); // stale or oversized: start over
      record = undefined;
    }
    let offset = record?.bytes ?? 0;
    received += offset;
    report();

    while (offset < file.size) {
      if (options.signal?.aborted) throw new DOMException('Download cancelled', 'AbortError');
      const end = Math.min(file.size, offset + chunkBytes) - 1;
      let added: number;
      if (store.appendFromUrl) {
        // Native store: the platform downloads straight into the file
        added = await store.appendFromUrl(file.path, file.size, options.baseUrl + file.path, offset, end);
        if (added <= 0) throw new Error(`Empty response for ${file.path} at ${offset}`);
      } else {
        const bytes = await options.fetcher(options.baseUrl + file.path, offset, end, options.signal);
        if (bytes.byteLength === 0) throw new Error(`Empty response for ${file.path} at ${offset}`);
        const keep = bytes.byteLength > end - offset + 1 ? bytes.subarray(0, end - offset + 1) : bytes;
        await store.append(file.path, file.size, keep);
        added = keep.byteLength;
      }
      offset += added;
      received += added;
      report();
    }

    // Verify before trusting the file
    await store.markComplete(file.path);
    const stored = await store.get(file.path);
    if (!stored || stored.bytes !== file.size) {
      await store.remove(file.path);
      throw new Error(`${file.path}: expected ${file.size} bytes, got ${stored?.bytes ?? 0}`);
    }
    const hash = await store.sha256(file.path);
    if (hash && hash !== file.sha256) {
      await store.remove(file.path);
      throw new Error(`${file.path}: checksum mismatch (the download is corrupt, try again)`);
    }
  }
}
