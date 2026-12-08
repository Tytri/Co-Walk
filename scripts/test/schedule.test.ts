import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { test } from 'node:test';

test('weather workflow covers 07:00-19:00 HKT at 30-minute intervals only', async () => {
  const yaml = await readFile(resolve('.github/workflows/weather.yml'), 'utf8');
  assert.match(yaml, /0,30 23 \* \* \*/);
  assert.match(yaml, /0,30 0-10 \* \* \*/);
  assert.match(yaml, /0 11 \* \* \*/);
  assert.doesNotMatch(yaml, /\*\/15/);
  assert.match(yaml, /07:00-19:00 HKT/);
});

test('community export stays hourly', async () => {
  const yaml = await readFile(resolve('.github/workflows/community.yml'), 'utf8');
  assert.match(yaml, /0 \* \* \* \*/);
  assert.match(yaml, /community-manifest\.json/);
});
