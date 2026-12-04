/** Messages between the main thread and korvaWorker.ts. */
export interface KorvaModelFiles {
  durationPredictor: ArrayBuffer;
  textEncoder: ArrayBuffer;
  vectorEstimator: ArrayBuffer;
  vocoder: ArrayBuffer;
  config: unknown; // onnx/tts.json
  indexer: number[]; // onnx/unicode_indexer.json
}

export type KorvaWorkerRequest =
  | { type: 'init'; files: KorvaModelFiles }
  | { type: 'synth'; id: string; text: string; voiceName: string; voice: unknown; steps: number; speed: number; seed?: number }
  | { type: 'cancel' }
  | { type: 'dispose' };

export type KorvaWorkerResponse =
  | { type: 'ready'; threads: number; loadMs: number }
  | { type: 'result'; id: string; samples: Float32Array; sampleRate: number; seconds: number; ms: number }
  | { type: 'error'; id?: string; message: string }
  | { type: 'disposed' };
