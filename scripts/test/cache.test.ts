import assert from 'node:assert/strict';
import { test } from 'node:test';
import { shouldDownload } from '../../web/src/cache.ts';

test('first download happens when no local version exists', () => {
  assert.equal(shouldDownload(undefined, 1), true);
});

test('unchanged version skips the download', () => {
  assert.equal(shouldDownload(3, 3), false);
});

test('newer version triggers a download', () => {
  assert.equal(shouldDownload(3, 4), true);
});

test('stale local version never triggers a download', () => {
  assert.equal(shouldDownload(5, 4), false);
});
