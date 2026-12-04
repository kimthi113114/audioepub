// End-to-end check of the TypeScript KorvaTTS port with ONNX Runtime Web (WASM, in Node):
//   KORVA_ASSETS_DIR=<folder with onnx/ and voice_styles/> node scripts/korva-smoke.mjs [steps] [voice] [out.wav]
// 1. predicted durations must match the Python reference fixture (deterministic part of the model);
// 2. synthesizes a paragraph and writes a WAV so the result can be listened to / analysed.
import fs from 'node:fs';
import path from 'node:path';
import * as ort from 'onnxruntime-web';
import { KorvaSynth, parseKorvaConfig, parseVoiceStyle } from '../src/services/local/korvaPipeline.ts';
import { encodeWav } from '../src/services/local/korvaAudio.ts';

const dir = process.env.KORVA_ASSETS_DIR;
if (!dir) throw new Error('set KORVA_ASSETS_DIR');
const steps = Number(process.argv[2] || 8);
const voiceName = process.argv[3] || 'khanh_vy';
const outPath = process.argv[4];
ort.env.wasm.numThreads = 1;

const read = (rel) => fs.readFileSync(path.join(dir, rel));
const session = async (name) => {
  const s = await ort.InferenceSession.create(new Uint8Array(read(`onnx/${name}.onnx`)), { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
  return { run: (feeds) => s.run(feeds) };
};
let t = Date.now();
const sessions = {
  durationPredictor: await session('duration_predictor'),
  textEncoder: await session('text_encoder'),
  vectorEstimator: await session('vector_estimator'),
  vocoder: await session('vocoder'),
};
console.log(`sessions created in ${((Date.now() - t) / 1000).toFixed(1)}s`);
const config = parseKorvaConfig(JSON.parse(read('onnx/tts.json')));
const synth = new KorvaSynth(ort, sessions, config, JSON.parse(read('onnx/unicode_indexer.json')));
const voice = parseVoiceStyle(voiceName, JSON.parse(read(`voice_styles/${voiceName}.json`)));

// 1) duration predictor vs Python
const { encodeText } = await import('../src/services/local/korvaText.ts');
const indexer = JSON.parse(read('onnx/unicode_indexer.json'));
const fixture = JSON.parse(fs.readFileSync(new URL('./fixtures/korva-duration.json', import.meta.url), 'utf8'));
let worst = 0;
for (const c of fixture) {
  const ids = encodeText(c.text, indexer, 'vi');
  const out = await sessions.durationPredictor.run({
    text_ids: new ort.Tensor('int64', BigInt64Array.from(ids, (n) => BigInt(n)), [1, ids.length]),
    style_dp: new ort.Tensor('float32', voice.dp, voice.dpDims),
    text_mask: new ort.Tensor('float32', new Float32Array(ids.length).fill(1), [1, 1, ids.length]),
  });
  const got = Number(Object.values(out)[0].data[0]);
  worst = Math.max(worst, Math.abs(got - c.duration_raw));
  console.log(`duration ${got.toFixed(5)} vs python ${c.duration_raw.toFixed(5)}  (${c.text.slice(0, 30)}...)`);
}
console.log(`worst duration difference: ${worst.toExponential(2)} s`);
if (worst > 1e-3) throw new Error('duration predictor does not match the Python reference');

// 2) full synthesis
const text = 'Trời vừa tảng sáng, sương mỏng còn vương trên mái ngói cũ của căn nhà ven sông. Lão Tư ngồi bên bếp lửa, chậm rãi rót chén trà nóng rồi khẽ nói: “Hai mươi năm rồi, ta vẫn chưa quên tiếng chuông chùa hôm ấy.”';
t = Date.now();
const result = await synth.synthesize(text, voice, { steps, seed: 0 });
const took = (Date.now() - t) / 1000;
console.log(`synthesized ${result.seconds.toFixed(1)}s of audio in ${took.toFixed(1)}s => ${(result.seconds / took).toFixed(2)}x real time (WASM, 1 thread, steps=${steps})`);
let peak = 0;
for (const v of result.samples) peak = Math.max(peak, Math.abs(v));
console.log(`peak ${peak.toFixed(3)}, samples ${result.samples.length}`);
if (outPath) fs.writeFileSync(outPath, encodeWav(result.samples, result.sampleRate));
