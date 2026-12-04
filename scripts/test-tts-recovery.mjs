import assert from 'node:assert/strict';
import { test } from 'node:test';
import { requestTTSBlob, TTSConnectionError } from '../src/services/ttsRequest.ts';
import { LookaheadQueue } from '../src/services/lookaheadQueue.ts';

test('transport failures and temporary HTTP responses retain a retryable error', async () => {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async () => { throw new TypeError('route changed'); };
    await assert.rejects(requestTTSBlob('/tts', {}), TTSConnectionError);
    globalThis.fetch = async () => new Response('', { status: 503 });
    await assert.rejects(requestTTSBlob('/tts', {}), TTSConnectionError);
    globalThis.fetch = async () => new Response('', { status: 400 });
    await assert.rejects(requestTTSBlob('/tts', {}), (error) => !(error instanceof TTSConnectionError));
  } finally { globalThis.fetch = original; }
});

test('timeout aborts a connection stalled before headers or during its body', async () => {
  const original = globalThis.fetch;
  try {
    for (const bodyStall of [false, true]) {
      globalThis.fetch = async (_url, { signal }) => {
        const neverUntilAbort = () => new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(new DOMException('timeout', 'AbortError')), { once: true });
        });
        return bodyStall ? { ok: true, blob: neverUntilAbort } : neverUntilAbort();
      };
      await assert.rejects(requestTTSBlob('/tts', {}, 10), TTSConnectionError);
    }
    globalThis.fetch = async () => new Response('audio');
    assert.equal((await requestTTSBlob('/tts', {})).size, 5);
  } finally { globalThis.fetch = original; }
});

test('old chapter rejection cannot delete a new chapter item at the same index', async () => {
  const queue = new LookaheadQueue();
  let rejectOld;
  const old = queue.prefetch(0, 'old', () => new Promise((_resolve, reject) => { rejectOld = reject; }));
  const handled = old.catch(() => {});
  queue.clear();
  const fresh = queue.prefetch(0, 'new', async () => new Blob(['new']));
  rejectOld(new Error('old route failed'));
  await handled;
  await fresh;
  assert.equal(queue.get(0)?.text, 'new');
  assert.equal(queue.hasReady(0), true);
  queue.clear();
});

test('revoking pending audio prevents stale URL allocation; clear releases serial backlog', async () => {
  const queue = new LookaheadQueue();
  let resolveOld;
  const old = queue.prefetchSerial(0, 'old', () => new Promise((resolve) => { resolveOld = resolve; }));
  const handled = old.catch((error) => error.message);
  await Promise.resolve();
  queue.clear();
  await queue.prefetchSerial(0, 'new', async () => new Blob(['new']));
  resolveOld(new Blob(['old']));
  assert.equal(await handled, 'cancelled');
  assert.equal(queue.get(0)?.text, 'new');
  queue.clear();
});

test('LookaheadQueue runs at most `concurrency` serial requests, in call order', async () => {
  const queue = new LookaheadQueue();
  queue.setConcurrency(2);
  let running = 0;
  let peak = 0;
  const started = [];
  const releases = [];
  const make = (i) => queue.prefetchSerial(i, `s${i}`, () => {
    started.push(i);
    running++;
    peak = Math.max(peak, running);
    return new Promise((resolve) => releases.push(() => { running--; resolve(new Blob([`b${i}`])); }));
  });
  const all = [0, 1, 2, 3, 4].map(make);
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(started, [0, 1]); // only two in flight
  releases.shift()(); // finish #0 -> #2 starts
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(started, [0, 1, 2]);
  while (releases.length || started.length < 5) {
    releases.shift()?.();
    await new Promise((r) => setTimeout(r, 5));
  }
  await Promise.all(all);
  assert.equal(peak, 2);
  assert.deepEqual(started, [0, 1, 2, 3, 4]);
  queue.clear();
});

test('LookaheadQueue.clear() cancels queued serial work and frees the slots', async () => {
  const queue = new LookaheadQueue();
  queue.setConcurrency(1);
  const stuck = queue.prefetchSerial(0, 'a', () => new Promise(() => {}));
  const waiting = queue.prefetchSerial(1, 'b', async () => new Blob(['b']));
  stuck.catch(() => {});
  queue.clear();
  await assert.rejects(waiting, /cancelled/);
  const fresh = await queue.prefetchSerial(2, 'c', async () => new Blob(['c'])); // not blocked by the stuck request
  assert.ok(fresh.startsWith('blob:'));
  queue.clear();
});

test('version helpers: ordering, v-prefix, suffix and native revision', async () => {
  const { compareVersions, isNewerVersion, nativeRevisionOf } = await import('../src/utils/versionCompare.ts');
  assert.equal(compareVersions('0.2.0', '0.1.9'), 1);
  assert.equal(compareVersions('v0.2.0', '0.2'), 0);
  assert.equal(compareVersions('0.10.0', '0.9.0'), 1); // numeric, not lexicographic
  assert.equal(isNewerVersion('0.2.1', '0.2.1-dev'), false);
  assert.equal(isNewerVersion('0.3.0', '0.2.9'), true);
  assert.equal(isNewerVersion('0.2.0', 'dev'), true);
  assert.equal(nativeRevisionOf('1.0.3'), 3);
  assert.equal(nativeRevisionOf('1.0'), 0);
});
