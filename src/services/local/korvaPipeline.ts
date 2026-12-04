/**
 * KorvaTTS inference (port of korvatts/tts.py + voice_style.py, Apache-2.0), independent of where ONNX Runtime
 * runs: it only needs sessions with `run(feeds)` and a `Tensor` constructor, so the same code serves the Web
 * Worker (onnxruntime-web), Node tests and, later, a native bridge.
 *
 * Pipeline: ids = encode(text) -> duration_predictor -> text_encoder -> Euler loop of `steps` vector_estimator
 * calls over a Gaussian latent -> vocoder -> trim to the predicted duration, remove the tail burst, fade out.
 */
import { chunkText, encodeText, KORVA_LANG } from './korvaText.ts';
import { cleanTail, joinWithSilence } from './korvaAudio.ts';

export const KORVA_DEFAULT_STEPS = 8; // the package default is 32 (0.8x real time on a desktop CPU)
export const KORVA_DEFAULT_SPEED = 1.05;
export const KORVA_MAX_STEPS = 64;
const MAX_CHUNK_CHARS = 300;

export interface KorvaTensorLike {
  data: ArrayLike<number> | BigInt64Array;
  dims: readonly number[];
}
export interface KorvaSession {
  run(feeds: Record<string, unknown>): Promise<Record<string, KorvaTensorLike>>;
}
export interface KorvaOrt {
  Tensor: new (type: 'float32' | 'int64', data: Float32Array | BigInt64Array, dims: number[]) => unknown;
}
export interface KorvaSessions {
  durationPredictor: KorvaSession;
  textEncoder: KorvaSession;
  vectorEstimator: KorvaSession;
  vocoder: KorvaSession;
}
export interface KorvaConfig {
  sampleRate: number;
  baseChunkSize: number;
  chunkCompress: number;
  latentDim: number;
}
export interface KorvaVoice {
  name: string;
  ttl: Float32Array;
  ttlDims: number[];
  dp: Float32Array;
  dpDims: number[];
}
export interface KorvaSynthOptions {
  steps?: number;
  speed?: number;
  silenceBetweenChunks?: number;
  seed?: number;
  /** Called between chunks: return true to stop early (the audio so far is returned). */
  shouldStop?: () => boolean;
}
export interface KorvaResult {
  samples: Float32Array;
  sampleRate: number;
  seconds: number;
}

/** Read the `ae`/`ttl` fields of onnx/tts.json. */
export const parseKorvaConfig = (json: any): KorvaConfig => ({
  sampleRate: json.ae.sample_rate,
  baseChunkSize: json.ae.base_chunk_size,
  chunkCompress: json.ttl.chunk_compress_factor,
  latentDim: json.ttl.latent_dim,
});

const flatten = (value: unknown, out: number[] = []): number[] => {
  if (Array.isArray(value)) value.forEach((v) => flatten(v, out));
  else out.push(Number(value));
  return out;
};

/** Voice style files hold style_ttl (1x50x256) and style_dp (1x8x16) as {data (nested or flat), dims}. */
export const parseVoiceStyle = (name: string, json: any): KorvaVoice => {
  const entry = (e: any) => {
    const dims = (e.dims as number[]).map(Number);
    const data = Float32Array.from(flatten(e.data));
    if (data.length !== dims.reduce((a, b) => a * b, 1)) throw new Error(`Invalid voice style file: ${name}`);
    return { data, dims };
  };
  const ttl = entry(json.style_ttl);
  const dp = entry(json.style_dp);
  if (ttl.dims[0] !== 1 || dp.dims[0] !== 1) throw new Error(`Voice style batch dim must be 1: ${name}`);
  return { name, ttl: ttl.data, ttlDims: ttl.dims, dp: dp.data, dpDims: dp.dims };
};

/** Small seeded generator (mulberry32) + Box-Muller, so a seed gives the same noise on every device. */
const makeGaussian = (seed?: number) => {
  let a = (seed ?? Math.floor(Math.random() * 2 ** 32)) >>> 0;
  const uniform = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return () => {
    let u = 0;
    while (u === 0) u = uniform();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * uniform());
  };
};

const first = (out: Record<string, KorvaTensorLike>): KorvaTensorLike => {
  const key = Object.keys(out)[0];
  if (!key) throw new Error('ONNX session returned no output');
  return out[key];
};

export class KorvaSynth {
  private readonly ort: KorvaOrt;
  private readonly sessions: KorvaSessions;
  private readonly config: KorvaConfig;
  private readonly indexer: ArrayLike<number>;

  // Explicit fields (not parameter properties): the Node test runner strips types and cannot compile those
  constructor(ort: KorvaOrt, sessions: KorvaSessions, config: KorvaConfig, indexer: ArrayLike<number>) {
    this.ort = ort;
    this.sessions = sessions;
    this.config = config;
    this.indexer = indexer;
  }

  get sampleRate(): number {
    return this.config.sampleRate;
  }

  private f32(data: Float32Array | number[], dims: number[]) {
    return new this.ort.Tensor('float32', data instanceof Float32Array ? data : Float32Array.from(data), dims);
  }

  private async inferChunk(
    text: string,
    voice: KorvaVoice,
    steps: number,
    speed: number,
    gaussian: () => number
  ): Promise<{ wav: Float32Array; seconds: number }> {
    const ids = encodeText(text, this.indexer, KORVA_LANG);
    if (ids.length === 0) return { wav: new Float32Array(0), seconds: 0 };
    const len = ids.length;
    const textIds = new this.ort.Tensor('int64', BigInt64Array.from(ids, (n) => BigInt(n)), [1, len]);
    const textMask = this.f32(new Float32Array(len).fill(1), [1, 1, len]);
    const styleTtl = this.f32(voice.ttl, voice.ttlDims);
    const styleDp = this.f32(voice.dp, voice.dpDims);

    const dur = first(
      await this.sessions.durationPredictor.run({ text_ids: textIds, style_dp: styleDp, text_mask: textMask })
    );
    const seconds = Math.fround(Number((dur.data as ArrayLike<number>)[0]) / speed);

    const textEmb = first(await this.sessions.textEncoder.run({ text_ids: textIds, style_ttl: styleTtl, text_mask: textMask }));
    const textEmbTensor = this.f32(Float32Array.from(textEmb.data as ArrayLike<number>), [...textEmb.dims]);

    // Gaussian latent sized for the predicted duration
    const wavLength = Math.floor(seconds * this.config.sampleRate);
    const chunk = this.config.baseChunkSize * this.config.chunkCompress;
    const latentLen = Math.max(1, Math.ceil(wavLength / chunk));
    const latentDim = this.config.latentDim * this.config.chunkCompress;
    let latent: Float32Array = new Float32Array(latentDim * latentLen);
    for (let i = 0; i < latent.length; i++) latent[i] = gaussian();
    const latentMask = this.f32(new Float32Array(latentLen).fill(1), [1, 1, latentLen]);

    const totalStep = this.f32([steps], [1]);
    for (let step = 0; step < steps; step++) {
      const out = first(
        await this.sessions.vectorEstimator.run({
          noisy_latent: this.f32(latent, [1, latentDim, latentLen]),
          text_emb: textEmbTensor,
          style_ttl: styleTtl,
          text_mask: textMask,
          latent_mask: latentMask,
          current_step: this.f32([step], [1]),
          total_step: totalStep,
        })
      );
      latent = Float32Array.from(out.data as ArrayLike<number>);
    }

    const voc = first(await this.sessions.vocoder.run({ latent: this.f32(latent, [1, latentDim, latentLen]) }));
    const all = voc.data as Float32Array;
    const wav = Float32Array.from(all.subarray(0, Math.min(all.length, Math.floor(seconds * this.config.sampleRate))));
    return { wav: cleanTail(wav, this.config.sampleRate), seconds };
  }

  /** Synthesize arbitrarily long text with one voice. */
  async synthesize(text: string, voice: KorvaVoice, options: KorvaSynthOptions = {}): Promise<KorvaResult> {
    const steps = Math.round(options.steps ?? KORVA_DEFAULT_STEPS);
    const speed = options.speed ?? KORVA_DEFAULT_SPEED;
    const silence = options.silenceBetweenChunks ?? 0.3;
    if (!(steps >= 1 && steps <= KORVA_MAX_STEPS)) throw new Error(`steps must be between 1 and ${KORVA_MAX_STEPS}`);
    if (!(speed >= 0.5 && speed <= 2)) throw new Error('speed must be between 0.5 and 2');
    if (!text || !text.trim()) throw new Error('text is empty');

    const gaussian = makeGaussian(options.seed);
    const pieces: Float32Array[] = [];
    for (const piece of chunkText(text, MAX_CHUNK_CHARS)) {
      if (pieces.length > 0 && options.shouldStop?.()) break;
      const { wav } = await this.inferChunk(piece, voice, steps, speed, gaussian);
      if (wav.length > 0) pieces.push(wav);
    }
    if (pieces.length === 0) throw new Error('nothing to synthesize');
    const samples = joinWithSilence(pieces, this.config.sampleRate, silence);
    return { samples, sampleRate: this.config.sampleRate, seconds: samples.length / this.config.sampleRate };
  }
}
