/**
 * On-device KorvaTTS engine (no server): model download + storage + a runtime that synthesizes sentences.
 *
 * Two runtimes run the same korvaPipeline.ts: a native ONNX Runtime bridge inside the iPhone app (korvaNative.ts,
 * plugins/korva-ort: multi-threaded, model files kept native) and, everywhere else, a Web Worker on ONNX Runtime
 * Web (WASM; single thread without cross-origin isolation, so much slower).
 */
import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { KORVA_DEFAULT_STEPS, KORVA_DEFAULT_SPEED } from './korvaPipeline.ts';
import { encodeWav } from './korvaAudio.ts';
import { KORVA_DEFAULT_BASE_URL, KORVA_FILES, KORVA_TOTAL_BYTES, KORVA_VOICES } from './korvaManifest.ts';
import {
  downloadKorvaModel,
  fetchRangeWithFetch,
  makeNativeRangeFetcher,
  missingKorvaFiles,
  NATIVE_CHUNK_BYTES,
  WEB_CHUNK_BYTES,
  type KorvaDownloadProgress,
} from './korvaDownload.ts';
import { createIdbKorvaStore, type KorvaFileStore } from './korvaStore.ts';
import { createNativeKorvaRuntime, createNativeKorvaStore, isKorvaNativeAvailable, KorvaOrtNative } from './korvaNative.ts';
import type { KorvaModelFiles, KorvaWorkerRequest, KorvaWorkerResponse } from './korvaWorkerTypes.ts';

export { KORVA_DEFAULT_STEPS, KORVA_DEFAULT_SPEED, KORVA_VOICES, KORVA_TOTAL_BYTES };
export type { KorvaDownloadProgress };

export type KorvaStatus = 'unsupported' | 'missing' | 'partial' | 'ready';

export interface KorvaSynthRequest {
  text: string;
  voice: string;
  steps?: number;
  speed?: number;
  seed?: number;
}
export interface KorvaSynthResult {
  samples: Float32Array;
  sampleRate: number;
  seconds: number;
  ms: number;
}

/** Where the model runs. Implementations: the Web Worker below; later a native bridge. */
export interface KorvaRuntime {
  readonly kind: 'wasm' | 'native';
  init(store: KorvaFileStore): Promise<{ threads: number; loadMs: number }>;
  synthesize(request: KorvaSynthRequest & { voiceJson: unknown }): Promise<KorvaSynthResult>;
  cancel(): void;
  dispose(): void;
}

const readModelFiles = async (store: KorvaFileStore): Promise<KorvaModelFiles> => {
  const json = async (path: string) => JSON.parse(new TextDecoder().decode(await store.read(path)));
  return {
    durationPredictor: await store.read('onnx/duration_predictor.onnx'),
    textEncoder: await store.read('onnx/text_encoder.onnx'),
    vectorEstimator: await store.read('onnx/vector_estimator.onnx'),
    vocoder: await store.read('onnx/vocoder.onnx'),
    config: await json('onnx/tts.json'),
    indexer: await json('onnx/unicode_indexer.json'),
  };
};

const createWorkerRuntime = (onCrash?: () => void): KorvaRuntime => {
  const worker = new Worker(new URL('./korvaWorker.ts', import.meta.url), { type: 'module' });
  const pending = new Map<string, { resolve: (r: KorvaSynthResult) => void; reject: (e: Error) => void }>();
  let ready: { resolve: (v: { threads: number; loadMs: number }) => void; reject: (e: Error) => void } | null = null;
  let counter = 0;

  worker.onmessage = (event: MessageEvent<KorvaWorkerResponse>) => {
    const msg = event.data;
    if (msg.type === 'ready') {
      ready?.resolve({ threads: msg.threads, loadMs: msg.loadMs });
      ready = null;
    } else if (msg.type === 'result') {
      pending.get(msg.id)?.resolve({ samples: msg.samples, sampleRate: msg.sampleRate, seconds: msg.seconds, ms: msg.ms });
      pending.delete(msg.id);
    } else if (msg.type === 'error') {
      const error = new Error(msg.message);
      if (msg.id && pending.has(msg.id)) {
        pending.get(msg.id)!.reject(error);
        pending.delete(msg.id);
      } else {
        ready?.reject(error);
        ready = null;
      }
    }
  };
  worker.onerror = (event) => {
    const error = new Error(event.message || 'KorvaTTS worker crashed');
    ready?.reject(error);
    ready = null;
    pending.forEach((p) => p.reject(error));
    pending.clear();
    onCrash?.();
  };
  const send = (message: KorvaWorkerRequest, transfer: Transferable[] = []) => worker.postMessage(message, transfer);

  return {
    kind: 'wasm',
    async init(store) {
      const files = await readModelFiles(store);
      return new Promise((resolve, reject) => {
        ready = { resolve, reject };
        send({ type: 'init', files }, [files.durationPredictor, files.textEncoder, files.vectorEstimator, files.vocoder]);
      });
    },
    synthesize(request) {
      const id = `s${++counter}`;
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        send({
          type: 'synth',
          id,
          text: request.text,
          voiceName: request.voice,
          voice: request.voiceJson,
          steps: request.steps ?? KORVA_DEFAULT_STEPS,
          speed: request.speed ?? KORVA_DEFAULT_SPEED,
          seed: request.seed,
        });
      });
    },
    cancel: () => send({ type: 'cancel' }),
    dispose() {
      worker.terminate();
      pending.forEach((p) => p.reject(new Error('KorvaTTS was unloaded')));
      pending.clear();
    },
  };
};

const BASE_URL_KEY = 'audioepub-korva-base';

export class KorvaEngine {
  private store: KorvaFileStore | null = null;
  private runtime: KorvaRuntime | null = null;
  private loading: Promise<{ threads: number; loadMs: number; kind: string }> | null = null;
  private voiceCache = new Map<string, unknown>();
  private busy: Promise<unknown> = Promise.resolve();

  /** Voice ids available once the model is downloaded. */
  readonly voices = KORVA_VOICES;

  static isSupported(): boolean {
    return typeof Worker !== 'undefined' && typeof indexedDB !== 'undefined' && typeof WebAssembly !== 'undefined';
  }

  private async getStore(): Promise<KorvaFileStore> {
    if (!this.store) this.store = isKorvaNativeAvailable() ? createNativeKorvaStore(KorvaOrtNative) : await createIdbKorvaStore();
    return this.store;
  }

  private baseUrl(): string {
    try {
      const override = localStorage.getItem(BASE_URL_KEY); // dev/test: serve the files from a local folder
      if (override) return override.endsWith('/') ? override : `${override}/`;
    } catch {
      /* storage unavailable */
    }
    return KORVA_DEFAULT_BASE_URL;
  }

  async getStatus(): Promise<{ status: KorvaStatus; downloadedBytes: number; totalBytes: number }> {
    if (!KorvaEngine.isSupported()) return { status: 'unsupported', downloadedBytes: 0, totalBytes: KORVA_TOTAL_BYTES };
    const store = await this.getStore();
    const missing = await missingKorvaFiles(store);
    const records = await store.list();
    const downloadedBytes = records.reduce((sum, r) => sum + (r.complete ? r.bytes : 0), 0);
    const status: KorvaStatus = missing.length === 0 ? 'ready' : records.length > 0 ? 'partial' : 'missing';
    return { status, downloadedBytes, totalBytes: KORVA_TOTAL_BYTES };
  }

  async download(onProgress?: (p: KorvaDownloadProgress) => void, signal?: AbortSignal): Promise<void> {
    // Native bridge: the store downloads straight into files (16 MB ranges, no base64). An older app build without
    // the bridge falls back to CapacitorHttp (4 MB base64 ranges); a browser uses fetch.
    const store = await this.getStore();
    const nativeHttp = Capacitor.isNativePlatform() && !store.appendFromUrl;
    await downloadKorvaModel(store, {
      baseUrl: this.baseUrl(),
      fetcher: nativeHttp ? makeNativeRangeFetcher(CapacitorHttp) : fetchRangeWithFetch,
      chunkBytes: nativeHttp ? NATIVE_CHUNK_BYTES : WEB_CHUNK_BYTES,
      onProgress,
      signal,
    });
  }

  /** Delete the downloaded model and free the memory. */
  async remove(): Promise<void> {
    this.dispose();
    await (await this.getStore()).clear();
  }

  /** Load the model into the runtime (idempotent). Needs the download to be complete. */
  load(): Promise<{ threads: number; loadMs: number; kind: string }> {
    if (!this.loading) {
      this.loading = (async () => {
        const { status } = await this.getStatus();
        if (status !== 'ready') throw new Error('KorvaTTS model is not downloaded');
        // A crashed worker must not stay registered: forget it so the next call reloads the model
        const runtime: KorvaRuntime = isKorvaNativeAvailable()
          ? createNativeKorvaRuntime(KorvaOrtNative)
          : createWorkerRuntime(() => {
              this.runtime = null;
              this.loading = null;
            });
        try {
          const info = await runtime.init(await this.getStore());
          this.runtime = runtime;
          return { ...info, kind: runtime.kind };
        } catch (error) {
          runtime.dispose();
          throw error;
        }
      })().catch((error) => {
        this.loading = null;
        throw error;
      });
    }
    return this.loading;
  }

  private async voiceJson(voice: string): Promise<unknown> {
    if (!this.voices.includes(voice)) throw new Error(`Unknown KorvaTTS voice: ${voice}`);
    if (!this.voiceCache.has(voice)) {
      const buffer = await (await this.getStore()).read(`voice_styles/${voice}.json`);
      this.voiceCache.set(voice, JSON.parse(new TextDecoder().decode(buffer)));
    }
    return this.voiceCache.get(voice);
  }

  /** Synthesize one piece of text. Calls are queued: the runtime handles one sentence at a time. */
  synthesize(request: KorvaSynthRequest): Promise<KorvaSynthResult> {
    const run = async () => {
      await this.load();
      return this.runtime!.synthesize({ ...request, voiceJson: await this.voiceJson(request.voice) });
    };
    const next = this.busy.then(run, run);
    this.busy = next.catch(() => undefined);
    return next;
  }

  /** Same as synthesize(), as a playable WAV Blob. */
  async synthesizeWav(request: KorvaSynthRequest): Promise<{ blob: Blob; seconds: number; ms: number }> {
    const r = await this.synthesize(request);
    return { blob: new Blob([encodeWav(r.samples, r.sampleRate) as BlobPart], { type: 'audio/wav' }), seconds: r.seconds, ms: r.ms };
  }

  /** Stop after the chunk being synthesized (the audio so far is still returned). */
  cancel(): void {
    this.runtime?.cancel();
  }

  /** Free the model memory (about 400 MB in the worker). It reloads on the next synthesize(). */
  dispose(): void {
    this.runtime?.dispose();
    this.runtime = null;
    this.loading = null;
  }
}

export const korvaEngine = new KorvaEngine();
export const KORVA_FILE_COUNT = KORVA_FILES.length;
