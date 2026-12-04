/**
 * Native ONNX Runtime bridge for KorvaTTS on iOS (plugins/korva-ort, Swift + onnxruntime-swift-package-manager).
 *
 * WebAssembly in the WebView runs on one thread (no cross-origin isolation) and measured only about 0.6x real
 * time at 5 steps on a desktop CPU. The native runtime keeps the verified TypeScript pipeline (korvaPipeline.ts)
 * and only moves the four ONNX sessions and the model files to native code:
 *  - model files live in Application Support/korva (downloaded natively, memory-mapped by ONNX Runtime);
 *  - each session.run crosses the Capacitor bridge as base64 tensors (a few hundred KB per step).
 */
import { Capacitor, registerPlugin } from '@capacitor/core';
import { KORVA_FILES } from './korvaManifest.ts';
import { KorvaSynth, parseKorvaConfig, parseVoiceStyle, type KorvaOrt, type KorvaSession, type KorvaTensorLike } from './korvaPipeline.ts';
import type { KorvaFileRecord, KorvaFileStore } from './korvaStore.ts';

export type KorvaSessionName = 'durationPredictor' | 'textEncoder' | 'vectorEstimator' | 'vocoder';

export interface KorvaNativeTensor {
  name: string;
  type: 'float32' | 'int64';
  dims: number[];
  data: string; // base64 of the little-endian tensor bytes
}

export interface KorvaOrtPlugin {
  fileStat(options: { path: string }): Promise<{ exists: boolean; size: number }>;
  fileAppend(options: { path: string; data: string }): Promise<{ size: number }>;
  fileAppendFromUrl(options: { path: string; url: string; start: number; end: number }): Promise<{ added: number; size: number }>;
  fileRead(options: { path: string }): Promise<{ data: string }>;
  fileSha256(options: { path: string }): Promise<{ sha256: string }>;
  fileRemove(options: { path: string }): Promise<void>;
  fileClear(): Promise<void>;
  fileList(): Promise<{ files: Array<{ path: string; size: number }> }>;
  load(options: { threads?: number; coreml?: boolean }): Promise<{ threads: number; loadMs: number; coreml: boolean }>;
  unload(): Promise<void>;
  run(options: { session: KorvaSessionName; inputs: KorvaNativeTensor[] }): Promise<{ outputs: KorvaNativeTensor[] }>;
}

export const KorvaOrtNative = registerPlugin<KorvaOrtPlugin>('KorvaOrt');

export const isKorvaNativeAvailable = (): boolean => {
  try {
    return Capacitor.getPlatform() === 'ios' && Capacitor.isPluginAvailable('KorvaOrt');
  } catch {
    return false;
  }
};

export const bytesToBase64 = (bytes: Uint8Array): string => {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
};

export const base64ToBytes = (base64: string): Uint8Array => {
  const binary = atob(base64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
};

/** The `ort` object korvaPipeline.ts needs: just a Tensor constructor (the data stays plain typed arrays). */
class NativeTensorValue {
  readonly type: 'float32' | 'int64';
  readonly data: Float32Array | BigInt64Array;
  readonly dims: number[];
  constructor(type: 'float32' | 'int64', data: Float32Array | BigInt64Array, dims: number[]) {
    this.type = type;
    this.data = data;
    this.dims = dims;
  }
}
export const nativeOrt: KorvaOrt = { Tensor: NativeTensorValue as unknown as KorvaOrt['Tensor'] };

const encodeTensor = (name: string, value: unknown): KorvaNativeTensor => {
  const t = value as NativeTensorValue;
  const view = t.data;
  return { name, type: t.type, dims: t.dims, data: bytesToBase64(new Uint8Array(view.buffer, view.byteOffset, view.byteLength)) };
};

const decodeTensor = (t: KorvaNativeTensor): KorvaTensorLike => {
  if (t.type !== 'float32') throw new Error(`Unexpected output type ${t.type} for ${t.name}`);
  const bytes = base64ToBytes(t.data);
  const aligned = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  return { data: new Float32Array(aligned), dims: t.dims };
};

export const makeNativeSession = (plugin: KorvaOrtPlugin, session: KorvaSessionName): KorvaSession => ({
  async run(feeds) {
    const { outputs } = await plugin.run({
      session,
      inputs: Object.entries(feeds).map(([name, value]) => encodeTensor(name, value)),
    });
    return Object.fromEntries(outputs.map((o) => [o.name, decodeTensor(o)]));
  },
});

/** KorvaFileStore backed by native files: big model files never pass through JavaScript. */
export const createNativeKorvaStore = (plugin: KorvaOrtPlugin): KorvaFileStore => {
  const expectedSize = (path: string) => KORVA_FILES.find((f) => f.path === path)?.size;
  const record = (path: string, size: number): KorvaFileRecord => {
    const expected = expectedSize(path) ?? size;
    return { path, size: expected, bytes: size, index: 0, complete: size === expected };
  };
  return {
    async list() {
      const { files } = await plugin.fileList();
      return files.map((f) => record(f.path, f.size));
    },
    async get(path) {
      const stat = await plugin.fileStat({ path });
      return stat.exists ? record(path, stat.size) : undefined;
    },
    async append(path, _size, chunk) {
      await plugin.fileAppend({ path, data: bytesToBase64(chunk) });
    },
    async appendFromUrl(path, _size, url, start, end) {
      const { added } = await plugin.fileAppendFromUrl({ path, url, start, end });
      return added;
    },
    async markComplete() {
      /* completeness is derived from the size on disk */
    },
    async read(path) {
      const { data } = await plugin.fileRead({ path });
      const bytes = base64ToBytes(data);
      return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    },
    async sha256(path) {
      return (await plugin.fileSha256({ path })).sha256;
    },
    async remove(path) {
      await plugin.fileRemove({ path });
    },
    async clear() {
      await plugin.fileClear();
    },
  };
};

export interface KorvaNativeRuntimeOptions {
  threads?: number;
  coreml?: boolean;
}

/** Loads the sessions natively, then runs the TypeScript pipeline against them. */
export const createNativeKorvaRuntime = (plugin: KorvaOrtPlugin, options: KorvaNativeRuntimeOptions = {}) => {
  let synth: KorvaSynth | null = null;
  let cancelled = false;
  return {
    kind: 'native' as const,
    async init(store: KorvaFileStore) {
      const info = await plugin.load({ threads: options.threads ?? 2, coreml: options.coreml ?? false });
      const json = async (path: string) => JSON.parse(new TextDecoder().decode(await store.read(path)));
      synth = new KorvaSynth(
        nativeOrt,
        {
          durationPredictor: makeNativeSession(plugin, 'durationPredictor'),
          textEncoder: makeNativeSession(plugin, 'textEncoder'),
          vectorEstimator: makeNativeSession(plugin, 'vectorEstimator'),
          vocoder: makeNativeSession(plugin, 'vocoder'),
        },
        parseKorvaConfig(await json('onnx/tts.json')),
        await json('onnx/unicode_indexer.json')
      );
      return { threads: info.threads, loadMs: info.loadMs };
    },
    async synthesize(request: { text: string; voice: string; voiceJson: unknown; steps?: number; speed?: number; seed?: number }) {
      if (!synth) throw new Error('KorvaTTS is not loaded');
      cancelled = false;
      const started = performance.now();
      const result = await synth.synthesize(request.text, parseVoiceStyle(request.voice, request.voiceJson), {
        steps: request.steps,
        speed: request.speed,
        seed: request.seed,
        shouldStop: () => cancelled,
      });
      return { ...result, ms: Math.round(performance.now() - started) };
    },
    cancel() {
      cancelled = true;
    },
    dispose() {
      synth = null;
      plugin.unload().catch(() => {});
    },
  };
};
