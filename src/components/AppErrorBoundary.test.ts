import test from 'node:test';
import assert from 'node:assert/strict';
import { AppErrorBoundary } from './AppErrorBoundary.tsx';

test('AppErrorBoundary.getDerivedStateFromError captures runtime and chunk load errors cleanly', () => {
  const runtimeState = AppErrorBoundary.getDerivedStateFromError(new Error('Unexpected state'));
  assert.equal(runtimeState.hasError, true);
  assert.equal(runtimeState.errorMessage, 'Unexpected state');
  assert.equal(runtimeState.isChunkError, false);

  const chunkState = AppErrorBoundary.getDerivedStateFromError(
    new TypeError('Failed to fetch dynamically imported module: /assets/EgyptDuneMap.js')
  );
  assert.equal(chunkState.hasError, true);
  assert.equal(chunkState.isChunkError, true);

  const stringState = AppErrorBoundary.getDerivedStateFromError('Storage access denied');
  assert.equal(stringState.hasError, true);
  assert.equal(stringState.errorMessage, 'Storage access denied');
  assert.equal(stringState.isChunkError, false);
});
