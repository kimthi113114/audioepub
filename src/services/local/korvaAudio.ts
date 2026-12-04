/**
 * Audio side of KorvaTTS (port of korvatts/audio_post.py, Apache-2.0): trailing-burst removal, fade-out and
 * WAV encoding. Trimming the waveform at the predicted duration can leave an abrupt cut or a detached
 * vocoder noise burst after the final pause; both click or crackle at the end of the file.
 */

const FRAME_S = 0.02; // RMS analysis frame
const SEARCH_S = 0.6; // how far from the end to look for a trailing pause
const GAP_RMS = 0.01; // below this RMS a frame counts as silence
const MIN_GAP_S = 0.05; // a pause must be at least this long to separate speech from a burst
const MAX_BURST_S = 0.35; // audio after the pause longer than this is treated as real speech
const BURST_PEAK = 0.4; // bursts run near clipping; trailing real speech stays below this after a pause
const KEEP_PAUSE_S = 0.05; // how much of the pause to keep after cutting
const FADE_S = 0.03;

const rms = (wav: Float32Array, start: number, length: number): number => {
  let sum = 0;
  for (let i = start; i < start + length; i++) sum += wav[i] * wav[i];
  return Math.sqrt(sum / length);
};

/** Start index of the trailing pause separating speech from a short burst, if there is one. */
const detachedBurstStart = (wav: Float32Array, sampleRate: number): number | null => {
  const frame = Math.floor(FRAME_S * sampleRate);
  const start = Math.max(0, wav.length - Math.floor(SEARCH_S * sampleRate));
  const minGap = MIN_GAP_S * sampleRate;
  let gapStart = 0;
  let run = 0;
  let best: number | null = null;
  for (let i = start; i < wav.length - frame; i += frame) {
    if (rms(wav, i, frame) < GAP_RMS) {
      if (run === 0) gapStart = i;
      run += frame;
    } else {
      if (run >= minGap) best = gapStart;
      run = 0;
    }
  }
  if (run >= minGap) best = gapStart;
  if (best === null) return null;

  const afterFrom = best + Math.floor(MIN_GAP_S * sampleRate);
  let peak = 0;
  for (let i = afterFrom; i < wav.length; i++) peak = Math.max(peak, Math.abs(wav[i]));
  const afterLen = Math.max(0, wav.length - afterFrom);
  if (peak < 0.05) return best; // only silence remains: trim it
  // A burst is short AND abnormally loud; anything long or moderate is real speech
  if (afterLen <= Math.floor(MAX_BURST_S * sampleRate) && peak >= BURST_PEAK) return best;
  return null;
};

const fadeOut = (wav: Float32Array, sampleRate: number, duration = FADE_S): void => {
  const n = Math.min(wav.length, Math.floor(duration * sampleRate));
  for (let i = 0; i < n; i++) wav[wav.length - n + i] *= 1 - i / Math.max(1, n - 1);
};

/** Returns wav with any trailing vocoder burst removed and the tail faded to zero (the input may be modified). */
export const cleanTail = (wav: Float32Array, sampleRate: number): Float32Array => {
  const cut = detachedBurstStart(wav, sampleRate);
  const out = cut !== null ? wav.subarray(0, cut + Math.floor(KEEP_PAUSE_S * sampleRate)) : wav;
  fadeOut(out, sampleRate);
  return out;
};

/** Concatenate pieces with `silenceSeconds` of silence between them. */
export const joinWithSilence = (pieces: Float32Array[], sampleRate: number, silenceSeconds: number): Float32Array => {
  const gap = Math.floor(silenceSeconds * sampleRate);
  let total = 0;
  pieces.forEach((p, i) => (total += p.length + (i > 0 ? gap : 0)));
  const out = new Float32Array(total);
  let at = 0;
  pieces.forEach((p, i) => {
    if (i > 0) at += gap;
    out.set(p, at);
    at += p.length;
  });
  return out;
};

/** 16-bit PCM mono WAV. */
export const encodeWav = (samples: Float32Array, sampleRate: number): Uint8Array => {
  const bytes = new Uint8Array(44 + samples.length * 2);
  const view = new DataView(bytes.buffer);
  const text = (offset: number, s: string) => [...s].forEach((c, i) => view.setUint8(offset + i, c.charCodeAt(0)));
  text(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  text(8, 'WAVE');
  text(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return bytes;
};
