import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import { spawn } from 'child_process';
import path from 'path';
import os from 'os';

// In-memory LRU cache for synthesized audio, bounded by size: one 48 kHz WAV sentence can be ~1 MB.
const MAX_CACHE_ENTRIES = 800;
const MAX_CACHE_BYTES = 128 * 1024 * 1024;
const audioCache = new Map();
let audioCacheBytes = 0;

function cacheGet(key) {
  const hit = audioCache.get(key);
  if (!hit) return null;
  // Map keeps insertion order: re-insert so the oldest entry is the least recently used.
  audioCache.delete(key);
  audioCache.set(key, hit);
  return hit;
}

function cachePut(key, buffer, mimeType) {
  const old = audioCache.get(key);
  if (old) {
    audioCacheBytes -= old.buffer.length;
    audioCache.delete(key);
  }
  audioCache.set(key, { buffer, mimeType });
  audioCacheBytes += buffer.length;
  while (audioCache.size > 1 && (audioCache.size > MAX_CACHE_ENTRIES || audioCacheBytes > MAX_CACHE_BYTES)) {
    const [oldestKey, oldest] = audioCache.entries().next().value;
    audioCache.delete(oldestKey);
    audioCacheBytes -= oldest.buffer.length;
  }
}

// Map of pre-initialized Edge-TTS instances per voice: { tts, lastUsed }
const ttsInstances = new Map();
const IDLE_TIMEOUT_MS = 90000; // 90s idle evict

function closeTTSInstance(voiceName) {
  const item = ttsInstances.get(voiceName);
  if (item) {
    ttsInstances.delete(voiceName);
    try {
      item.tts.close();
    } catch {}
  }
}

async function getTTSInstance(voiceName, forceNew = false) {
  if (!forceNew && ttsInstances.has(voiceName)) {
    const item = ttsInstances.get(voiceName);
    item.lastUsed = Date.now();
    return item.tts;
  }
  if (forceNew) {
    closeTTSInstance(voiceName);
  }
  const tts = new MsEdgeTTS({
    connectionTimeoutMs: 15000,
    synthesisTimeoutMs: 30000,
  });
  await tts.setMetadata(voiceName, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
  ttsInstances.set(voiceName, { tts, lastUsed: Date.now() });
  return tts;
}

// Periodic cleanup must not keep a build process alive when Vite imports this module.
setInterval(() => {
  const now = Date.now();
  for (const [voiceName, item] of ttsInstances.entries()) {
    if (now - item.lastUsed > IDLE_TIMEOUT_MS) {
      closeTTSInstance(voiceName);
    }
  }
}, 30000).unref();

async function synthesizeEdgeAudio(targetVoice, cleanText, rateStr, pitchStr) {
  const doSynth = async (forceNew) => {
    const tts = await getTTSInstance(targetVoice, forceNew);
    return new Promise((resolve, reject) => {
      let isDone = false;
      const { audioStream } = tts.toStream(cleanText, {
        rate: rateStr,
        pitch: pitchStr,
      });

      const chunks = [];
      audioStream.on('data', (c) => chunks.push(c));
      audioStream.on('end', () => {
        if (isDone) return;
        isDone = true;
        resolve(Buffer.concat(chunks));
      });
      audioStream.on('error', (err) => {
        if (isDone) return;
        isDone = true;
        closeTTSInstance(targetVoice);
        reject(err);
      });
    });
  };

  try {
    return await doSynth(false);
  } catch (err) {
    console.warn(`[Edge-TTS] Stream error (${err?.message}). Retrying once with fresh connection...`);
    await new Promise((r) => setTimeout(r, 500));
    return await doSynth(true);
  }
}

// Local Python worker pool. Several workers side by side give VieNeu Turbo more than 2x real-time throughput
// (measured on 8 cores: one worker ~1.4x, two ~2.4x), which listening at speed 2.0 needs. Each worker gets its own
// port and a share of the cores. Override with TTS_WORKERS / TTS_THREADS / TTS_WORKER_BASE_PORT / VIENEU_PRELOAD.
const WORKER_COUNT = Math.max(1, parseInt(process.env.TTS_WORKERS || '2', 10) || 2);
const WORKER_BASE_PORT = parseInt(process.env.TTS_WORKER_BASE_PORT || '5055', 10) || 5055;
const WORKER_THREADS =
  parseInt(process.env.TTS_THREADS || '', 10) ||
  Math.max(2, Math.floor(Math.max(1, os.cpus().length / 2) / WORKER_COUNT));
// Model loaded by every worker at start so the second worker is not cold when it gets its first sentence.
// 'none' skips it (workers then load on first use).
const VIENEU_PRELOAD = process.env.VIENEU_PRELOAD ?? 'v3turbo';

const workers = Array.from({ length: WORKER_COUNT }, (_, index) => ({
  index,
  port: WORKER_BASE_PORT + index,
  url: `http://127.0.0.1:${WORKER_BASE_PORT + index}`,
  starting: false,
  ready: false,
  inflight: 0,
}));
let workerRoundRobin = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function checkWorkerHealth(worker) {
  try {
    const res = await fetch(`${worker.url}/health`, {
      signal: AbortSignal.timeout(1200),
    });
    if (res.ok) {
      const data = await res.json();
      worker.ready = true;
      return data;
    }
  } catch {}
  worker.ready = false;
  return null;
}

async function ensureWorker(worker) {
  if (await checkWorkerHealth(worker)) return true;

  if (worker.starting) {
    for (let i = 0; i < 60; i++) {
      await sleep(600);
      if (await checkWorkerHealth(worker)) return true;
    }
    return false;
  }

  worker.starting = true;
  try {
    console.log(`[TTS Middleware] Launching python TTS worker #${worker.index} on :${worker.port} (${WORKER_THREADS} threads)...`);
    const workerScript = path.resolve(process.cwd(), 'server', 'tts_worker.py');
    const child = spawn('python', [workerScript], {
      detached: true,
      stdio: 'ignore',
      env: {
        ...process.env,
        PYTHONIOENCODING: 'utf-8',
        PORT: String(worker.port),
        TORCH_THREADS: String(WORKER_THREADS),
        VIENEU_PRELOAD: VIENEU_PRELOAD === 'none' ? '' : VIENEU_PRELOAD,
      },
    });
    child.unref();

    for (let i = 0; i < 60; i++) {
      await sleep(600);
      if (await checkWorkerHealth(worker)) {
        console.log(`[TTS Middleware] Python TTS worker #${worker.index} is ready!`);
        return true;
      }
    }
  } catch (err) {
    console.error(`[TTS Middleware] Failed to spawn python TTS worker #${worker.index}:`, err);
  } finally {
    worker.starting = false;
  }
  return false;
}

/** Least busy worker that is up; ties go round-robin so equal workers share the load. */
function pickReadyWorker() {
  let best = null;
  for (let k = 0; k < workers.length; k++) {
    const w = workers[(workerRoundRobin + k) % workers.length];
    if (w.ready && (!best || w.inflight < best.inflight)) best = w;
  }
  workerRoundRobin = (workerRoundRobin + 1) % workers.length;
  return best;
}

/** Waits for any worker (starting all of them if needed); the others keep starting in the background. */
async function acquireWorker() {
  let worker = pickReadyWorker();
  if (worker) return worker;
  workers.forEach((w) => ensureWorker(w).catch(() => {}));
  for (let i = 0; i < 60; i++) {
    await sleep(500);
    worker = pickReadyWorker();
    if (worker) return worker;
  }
  return null;
}

async function checkPoolHealth() {
  const all = await Promise.all(workers.map((w) => checkWorkerHealth(w)));
  const up = all.filter(Boolean);
  if (!up.length) return null;
  return {
    kokoro_ready: up.some((h) => h.kokoro_ready),
    vieneu_ready: up.some((h) => h.vieneu_ready),
    workers: WORKER_COUNT,
    workers_up: up.length,
  };
}

// Ensure the workers are checked/started at boot
workers.forEach((w) => ensureWorker(w).catch(() => {}));

const KOKORO_VOICE_KEYS = [
  'diem_trinh', 'mai_linh', 'hung_thinh', 'ngoc_huyen',
  'duc_an', 'duc_duy', 'mai_loan', 'manh_dung',
  'my_yen', 'phat_tai', 'storyvert', 'thanh_dat',
  'thuc_trinh', 'tuan_ngoc'
];

const VIENEU_VOICE_KEYS = [
  'minh_quan', 'ai_han', 'my_duyen', 'duc_tri',
  'huu_quan', 'xuan_tien', 'mai_anh', 'truc_ly',
  'anh_khoi', 'manh_dung', 'adam', 'phuong_trang',
  'bao_ngoc', 'tuan_kiet'
];

export function createTTSMiddleware() {
  return async (req, res, next) => {
    // Only handle /api/tts
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname !== '/api/tts') {
      return next();
    }

    // CORS: the iOS app (Capacitor, origin capacitor://localhost) calls this API cross-origin
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') {
      res.statusCode = 204;
      return res.end();
    }

    try {
      // 0. Handle health query
      if (url.searchParams.get('health') === '1') {
        const health = await checkPoolHealth();
        res.setHeader('Content-Type', 'application/json');
        return res.end(
          JSON.stringify({
            ok: true,
            worker: !!health,
            kokoro_ready: health?.kokoro_ready ?? false,
            vieneu_ready: health?.vieneu_ready ?? false,
          })
        );
      }

      let text = '';
      let voice = 'vi-VN-HoaiMyNeural';
      let engine = 'edge';
      let mode = '';
      let rate = 1.0;
      let pitch = 1.0;

      if (req.method === 'GET') {
        text = url.searchParams.get('text') || '';
        voice = url.searchParams.get('voice') || 'vi-VN-HoaiMyNeural';
        engine = url.searchParams.get('engine') || 'edge';
        mode = url.searchParams.get('mode') || '';
        rate = parseFloat(url.searchParams.get('rate') || '1.0');
        pitch = parseFloat(url.searchParams.get('pitch') || '1.0');
      } else if (req.method === 'POST') {
        // Read JSON body
        const buffers = [];
        for await (const chunk of req) {
          buffers.push(chunk);
        }
        const bodyStr = Buffer.concat(buffers).toString('utf8');
        try {
          const data = JSON.parse(bodyStr || '{}');
          text = data.text || '';
          voice = data.voice || 'vi-VN-HoaiMyNeural';
          engine = data.engine || 'edge';
          mode = data.mode || '';
          rate = data.rate !== undefined ? parseFloat(data.rate) : 1.0;
          pitch = data.pitch !== undefined ? parseFloat(data.pitch) : 1.0;
        } catch {
          text = '';
        }
      } else {
        res.statusCode = 405;
        return res.end('Method Not Allowed');
      }

      let cleanText = text.trim();
      if (!cleanText) {
        res.statusCode = 400;
        return res.end('Missing text parameter');
      }

      // Skip synthesis if text has no letters or digits (e.g. only "...", "---", "***")
      if (!/[\p{L}\p{N}]/u.test(cleanText)) {
        res.statusCode = 204;
        return res.end();
      }

      // Normalize ellipsis to prevent neural TTS from vocalizing "chấm chấm chấm" or stuttering
      cleanText = cleanText
        .replace(/[.…]{2,}$/u, '.')
        .replace(/…$/u, '.')
        .replace(/\s*[.…]{2,}\s*/gu, ', ')
        .replace(/\s*…\s*/gu, ', ')
        .replace(/,\s*,+/g, ',')
        .replace(/\.\s*\.+/g, '.')
        .trim();

      // Check Cache
      const cacheKey = `${engine}:${mode}:${voice}:${rate.toFixed(2)}:${pitch.toFixed(2)}:${cleanText}`;
      const cached = cacheGet(cacheKey);
      if (cached) {
        res.setHeader('Content-Type', cached.mimeType || 'audio/mpeg');
        res.setHeader('Content-Length', cached.buffer.length);
        res.setHeader('X-Cache', 'HIT');
        res.setHeader('Cache-Control', 'public, max-age=86400');
        return res.end(cached.buffer);
      }

      // 1. Determine target engine
      const voiceLower = voice.toLowerCase().trim();
      // An explicit engine wins: voice ids can collide between engines (e.g. "ngoc_huyen")
      const isKokoro =
        engine === 'kokoro' ||
        (engine !== 'vieneu' &&
          (voiceLower.startsWith('kokoro:') ||
            KOKORO_VOICE_KEYS.some((k) => voiceLower === k || voiceLower === `kokoro:${k}`)));

      const isVieNeu =
        !isKokoro &&
        (engine === 'vieneu' ||
          voiceLower.startsWith('vieneu:') ||
          VIENEU_VOICE_KEYS.some((k) => voiceLower === k || voiceLower === `vieneu:${k}`));

      // Handle Kokoro or VieNeu via local Python worker
      if (isKokoro || isVieNeu) {
        const worker = await acquireWorker();
        if (worker) {
          worker.inflight++;
          res.setHeader('X-TTS-Worker', String(worker.index));
          res.once('close', () => {
            worker.inflight--;
          });
          const reqEngine = isKokoro ? 'kokoro' : 'vieneu';
          let reqVoice = voiceLower.replace(/^(kokoro|vieneu):/, '');

          const resp = await fetch(`${worker.url}/tts`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              text: cleanText,
              engine: reqEngine,
              voice: reqVoice,
              speed: rate,
              mode: isVieNeu && mode ? mode : undefined,
            }),
          }).catch((err) => {
            worker.ready = false; // re-checked (and restarted if needed) by the next request
            throw err;
          });

          if (resp.ok) {
            const arrBuf = await resp.arrayBuffer();
            const rawBuf = Buffer.from(arrBuf);

            cachePut(cacheKey, rawBuf, 'audio/wav');

            res.setHeader('Content-Type', 'audio/wav');
            res.setHeader('Content-Length', rawBuf.length);
            res.setHeader('X-Cache', 'MISS');
            res.setHeader('Cache-Control', 'public, max-age=86400');
            return res.end(rawBuf);
          }
          // Never answer in another engine's voice: report the failure and let the client retry or pause.
          const errStr = await resp.text();
          console.error(`[TTS Worker] Error response (${resp.status}):`, errStr);
          res.statusCode = resp.status >= 400 && resp.status < 500 ? resp.status : 502;
          return res.end(`TTS worker error: ${errStr.slice(0, 300)}`);
        }
        console.warn('[TTS Middleware] Worker not available for Kokoro/VieNeu');
        res.statusCode = 503;
        return res.end('TTS worker is not ready');
      }

      // 2. Microsoft Studio / Edge-TTS Engine (Hoài My, Nam Minh, Jenny)
      let targetEdgeVoice = 'vi-VN-HoaiMyNeural';
      if (voice.startsWith('vi-') || voice.startsWith('en-') || voice.endsWith('Neural')) {
        targetEdgeVoice = voice;
      } else if (voiceLower.includes('nam') || voiceLower.includes('minh')) {
        targetEdgeVoice = 'vi-VN-NamMinhNeural';
      }

      const ratePercent = Math.round((rate - 1.0) * 100);
      const rateStr = ratePercent >= 0 ? `+${ratePercent}%` : `${ratePercent}%`;

      const pitchHz = Math.round((pitch - 1.0) * 50);
      const pitchStr = pitchHz >= 0 ? `+${pitchHz}Hz` : `${pitchHz}Hz`;

      const audioBuffer = await synthesizeEdgeAudio(targetEdgeVoice, cleanText, rateStr, pitchStr);

      cachePut(cacheKey, audioBuffer, 'audio/mpeg');

      res.setHeader('Content-Type', 'audio/mpeg');
      res.setHeader('Content-Length', audioBuffer.length);
      res.setHeader('X-Cache', 'MISS');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.end(audioBuffer);
    } catch (err) {
      console.error('TTS Middleware internal error:', err);
      if (!res.headersSent) {
        res.statusCode = 500;
        res.end(`Internal server error: ${err.message}`);
      }
    }
  };
}
