/// <reference lib="webworker" />
/**
 * Web Worker that runs the KorvaTTS pipeline on ONNX Runtime Web (WASM, CPU). Kept off the main thread so the
 * reader stays responsive while a sentence is synthesised.
 *
 * Without cross-origin isolation (the iOS WebView serves capacitor://localhost with no COOP/COEP headers)
 * WebAssembly threads are unavailable and ORT runs on one thread: correct but slow (measured about 1x real
 * time at 3 steps on a desktop CPU). A native runtime can replace this worker behind the same interface.
 */
import * as ort from 'onnxruntime-web/wasm';
import wasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';
import mjsUrl from 'onnxruntime-web/ort-wasm-simd-threaded.mjs?url';
import { KorvaSynth, parseKorvaConfig, parseVoiceStyle, type KorvaSession } from './korvaPipeline.ts';
import type { KorvaWorkerRequest, KorvaWorkerResponse } from './korvaWorkerTypes.ts';

const scope = self as unknown as DedicatedWorkerGlobalScope;
let synth: KorvaSynth | null = null;
let cancelled = false;

const post = (message: KorvaWorkerResponse, transfer: Transferable[] = []) => scope.postMessage(message, transfer);

const makeSession = async (buffer: ArrayBuffer): Promise<KorvaSession> => {
  const session = await ort.InferenceSession.create(new Uint8Array(buffer), {
    executionProviders: ['wasm'],
    graphOptimizationLevel: 'all',
  });
  return { run: (feeds) => session.run(feeds as Record<string, ort.Tensor>) as never };
};

scope.onmessage = async (event: MessageEvent<KorvaWorkerRequest>) => {
  const msg = event.data;
  try {
    if (msg.type === 'init') {
      ort.env.wasm.wasmPaths = { wasm: wasmUrl, mjs: mjsUrl };
      const threads = scope.crossOriginIsolated ? Math.max(1, Math.min(4, navigator.hardwareConcurrency || 2)) : 1;
      ort.env.wasm.numThreads = threads;
      const started = performance.now();
      const sessions = {
        durationPredictor: await makeSession(msg.files.durationPredictor),
        textEncoder: await makeSession(msg.files.textEncoder),
        vectorEstimator: await makeSession(msg.files.vectorEstimator),
        vocoder: await makeSession(msg.files.vocoder),
      };
      synth = new KorvaSynth(ort as never, sessions, parseKorvaConfig(msg.files.config), msg.files.indexer);
      post({ type: 'ready', threads, loadMs: Math.round(performance.now() - started) });
    } else if (msg.type === 'synth') {
      if (!synth) throw new Error('KorvaTTS is not loaded');
      cancelled = false;
      const started = performance.now();
      const result = await synth.synthesize(msg.text, parseVoiceStyle(msg.voiceName, msg.voice), {
        steps: msg.steps,
        speed: msg.speed,
        seed: msg.seed,
        shouldStop: () => cancelled,
      });
      post(
        {
          type: 'result',
          id: msg.id,
          samples: result.samples,
          sampleRate: result.sampleRate,
          seconds: result.seconds,
          ms: Math.round(performance.now() - started),
        },
        [result.samples.buffer]
      );
    } else if (msg.type === 'cancel') {
      cancelled = true;
    } else if (msg.type === 'dispose') {
      synth = null;
      post({ type: 'disposed' });
    }
  } catch (error) {
    post({ type: 'error', id: 'id' in msg ? msg.id : undefined, message: error instanceof Error ? error.message : String(error) });
  }
};
