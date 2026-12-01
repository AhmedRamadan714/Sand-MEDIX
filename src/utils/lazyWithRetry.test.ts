import test from 'node:test';
import assert from 'node:assert/strict';
import { isChunkLoadError, loadWithRetry } from './lazyWithRetry.ts';

test('isChunkLoadError detects dynamic import and chunk load errors across browsers', () => {
  assert.equal(isChunkLoadError(new Error('ChunkLoadError: Loading chunk 12 failed')), true);
  assert.equal(
    isChunkLoadError(new TypeError('Failed to fetch dynamically imported module: /assets/Map.js')),
    true
  );
  assert.equal(isChunkLoadError('Importing a module script failed.'), true);
  assert.equal(isChunkLoadError(new Error('Failed to load module script: MIME type text/html')), true);
  assert.equal(isChunkLoadError(new Error('Loading CSS chunk 4 failed.')), true);
  assert.equal(isChunkLoadError(new Error('Unable to preload CSS for /assets/style.css')), true);
  assert.equal(isChunkLoadError(new Error('Generic runtime validation error')), false);
});

test('loadWithRetry recovers from transient dynamic import failure without hanging', async () => {
  let attempts = 0;
  const result = await loadWithRetry(
    async () => {
      attempts += 1;
      if (attempts < 3) {
        throw new Error('Failed to fetch dynamically imported module: /assets/TimelineAnalytics.js');
      }
      return { ok: true };
    },
    { retries: 2, retryDelayMs: 0 }
  );

  assert.equal(attempts, 3);
  assert.deepEqual(result, { ok: true });
});

test('loadWithRetry rethrows immediately when non-chunk error persists beyond first retry', async () => {
  let attempts = 0;
  await assert.rejects(
    () =>
      loadWithRetry(
        async () => {
          attempts += 1;
          throw new Error('SyntaxError: unexpected token');
        },
        { retries: 3, retryDelayMs: 0 }
      ),
    /SyntaxError: unexpected token/
  );
  // 1 initial attempt + 1 automatic first-attempt retry, then stops because error is not a chunk error
  assert.equal(attempts, 2);
});
