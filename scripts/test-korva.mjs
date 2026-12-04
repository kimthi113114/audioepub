// Unit tests for the on-device KorvaTTS port (src/services/local/korva*.ts).
// Text tests compare against fixtures generated with the reference Python package (korvatts 0.1.3):
//   scripts/fixtures/korva-text.json. The character-id tests need onnx/unicode_indexer.json from the model
//   download: set KORVA_ASSETS_DIR to the folder that holds onnx/ and voice_styles/.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { chunkText, encodeText, normalizeText } from '../src/services/local/korvaText.ts';
import { cleanTail, encodeWav, joinWithSilence } from '../src/services/local/korvaAudio.ts';
import { parseKorvaConfig, parseVoiceStyle } from '../src/services/local/korvaPipeline.ts';

const fixture = JSON.parse(fs.readFileSync(new URL('./fixtures/korva-text.json', import.meta.url), 'utf8'));
const assetsDir = process.env.KORVA_ASSETS_DIR;
const indexerPath = assetsDir && path.join(assetsDir, 'onnx', 'unicode_indexer.json');
const haveIndexer = !!indexerPath && fs.existsSync(indexerPath);

test('normalizeText matches the Python reference', () => {
  for (const c of fixture.cases) assert.equal(normalizeText(c.text, 'vi'), c.normalized, c.text);
});

test('chunkText matches the Python reference', () => {
  for (const c of fixture.chunks) assert.deepEqual(chunkText(c.text, c.max_len), c.chunks, `max_len ${c.max_len}`);
});

test('character ids match the Python reference', { skip: !haveIndexer && 'set KORVA_ASSETS_DIR to run' }, () => {
  const indexer = JSON.parse(fs.readFileSync(indexerPath, 'utf8'));
  for (const c of fixture.cases) assert.deepEqual(encodeText(c.text, indexer, 'vi'), c.ids, c.text);
});

test('voice style parsing accepts nested and flat data and rejects bad shapes', () => {
  const nested = parseVoiceStyle('v', {
    style_ttl: { dims: [1, 2, 3], data: [[[1, 2, 3], [4, 5, 6]]] },
    style_dp: { dims: [1, 1, 2], data: [[[7, 8]]] },
  });
  assert.deepEqual([...nested.ttl], [1, 2, 3, 4, 5, 6]);
  const flat = parseVoiceStyle('v', { style_ttl: { dims: [1, 2, 3], data: [1, 2, 3, 4, 5, 6] }, style_dp: { dims: [1, 1, 2], data: [7, 8] } });
  assert.deepEqual([...flat.dp], [7, 8]);
  assert.throws(() => parseVoiceStyle('bad', { style_ttl: { dims: [1, 2, 3], data: [1, 2] }, style_dp: { dims: [1, 1, 2], data: [7, 8] } }));
  assert.throws(() => parseVoiceStyle('batch', { style_ttl: { dims: [2, 1, 1], data: [1, 2] }, style_dp: { dims: [1, 1, 2], data: [7, 8] } }));
});

test('parseKorvaConfig reads the model config fields', () => {
  assert.deepEqual(
    parseKorvaConfig({ ae: { sample_rate: 44100, base_chunk_size: 512 }, ttl: { chunk_compress_factor: 6, latent_dim: 24 } }),
    { sampleRate: 44100, baseChunkSize: 512, chunkCompress: 6, latentDim: 24 }
  );
});

const audioCases = JSON.parse(fs.readFileSync(new URL('./fixtures/korva-audio.json', import.meta.url), 'utf8'));
test('cleanTail matches the Python reference (burst removal, trailing silence, fade)', () => {
  for (const c of audioCases) {
    const wav = new Float32Array(c.n);
    for (const [from, to, value] of c.segments) wav.fill(value, from, to);
    const out = cleanTail(wav, 1000);
    assert.equal(out.length, c.expected_length, c.name);
    for (const [index, expected] of Object.entries(c.probe)) {
      assert.ok(Math.abs(out[Number(index)] - expected) < 1e-5, `${c.name} sample ${index}: ${out[Number(index)]} vs ${expected}`);
    }
  }
});

test('joinWithSilence inserts gaps only between pieces', () => {
  const out = joinWithSilence([new Float32Array([1, 1]), new Float32Array([2])], 10, 0.3);
  assert.deepEqual([...out], [1, 1, 0, 0, 0, 2]);
});

test('encodeWav writes a valid 16-bit mono header and clamps samples', () => {
  const wav = encodeWav(new Float32Array([0, 1, -1, 2]), 44100);
  const view = new DataView(wav.buffer);
  assert.equal(String.fromCharCode(...wav.slice(0, 4)), 'RIFF');
  assert.equal(view.getUint32(24, true), 44100);
  assert.equal(view.getUint16(34, true), 16);
  assert.equal(view.getUint32(40, true), 8);
  assert.equal(view.getInt16(44 + 2, true), 0x7fff);
  assert.equal(view.getInt16(44 + 4, true), -0x8000);
  assert.equal(view.getInt16(44 + 6, true), 0x7fff); // 2 clamps to full scale
});

// ---- native bridge adapter (plugins/korva-ort) with a mock plugin -------------------------------------------
const { bytesToBase64, base64ToBytes, makeNativeSession, nativeOrt, createNativeKorvaStore } = await import('../src/services/local/korvaNative.ts');
const { KORVA_FILES } = await import('../src/services/local/korvaManifest.ts');

test('native bridge: base64 helpers round-trip large arrays', () => {
  const bytes = new Uint8Array(100_000).map((_, i) => (i * 31) % 256);
  assert.deepEqual(base64ToBytes(bytesToBase64(bytes)), bytes);
});

test('native bridge: tensors cross the bridge as base64 and come back as Float32Array', async () => {
  let seen;
  const plugin = {
    async run(options) {
      seen = options;
      const latent = options.inputs.find((i) => i.name === 'noisy_latent');
      const doubled = new Float32Array(base64ToBytes(latent.data).buffer.slice(0));
      return { outputs: [{ name: 'latent', type: 'float32', dims: [1, 3], data: bytesToBase64(new Uint8Array(doubled.map((v) => v * 2).buffer)) }] };
    },
  };
  const session = makeNativeSession(plugin, 'vectorEstimator');
  const ids = new nativeOrt.Tensor('int64', BigInt64Array.from([5n, 7n]), [1, 2]);
  const x = new nativeOrt.Tensor('float32', Float32Array.from([1, 2, 3]), [1, 3]);
  const out = await session.run({ text_ids: ids, noisy_latent: x });
  assert.equal(seen.session, 'vectorEstimator');
  assert.deepEqual(seen.inputs.map((i) => [i.name, i.type, i.dims]), [['text_ids', 'int64', [1, 2]], ['noisy_latent', 'float32', [1, 3]]]);
  assert.equal(base64ToBytes(seen.inputs[0].data).length, 16); // two int64 values
  assert.deepEqual([...out.latent.data], [2, 4, 6]);
  assert.deepEqual([...out.latent.dims], [1, 3]);
});

test('native store: completeness comes from the size on disk versus the manifest', async () => {
  const sizes = new Map([[KORVA_FILES[0].path, KORVA_FILES[0].size], [KORVA_FILES[1].path, 123]]);
  const plugin = {
    async fileList() { return { files: [...sizes].map(([path, size]) => ({ path, size })) }; },
    async fileStat({ path }) { return sizes.has(path) ? { exists: true, size: sizes.get(path) } : { exists: false, size: 0 }; },
    async fileAppendFromUrl({ path, start, end }) { sizes.set(path, end + 1); return { added: end - start + 1, size: end + 1 }; },
  };
  const store = createNativeKorvaStore(plugin);
  const list = await store.list();
  assert.equal(list.find((r) => r.path === KORVA_FILES[0].path).complete, true);
  assert.equal(list.find((r) => r.path === KORVA_FILES[1].path).complete, false);
  assert.equal(await store.get('nope'), undefined);
  assert.equal(await store.appendFromUrl(KORVA_FILES[1].path, KORVA_FILES[1].size, 'u', 123, 999), 877);
});
