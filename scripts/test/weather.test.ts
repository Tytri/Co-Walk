import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { buildSnapshot, parseSolarCsv, parseWeatherJson, refreshWeather, SOLAR_CSV_URL } from '../src/weather.ts';

const csv = `\uFEFF日期時間,自動氣象站,太陽總輻射量（瓦特/平方米）,太陽直接輻射量（瓦特/平方米）,太陽漫射輻射量（瓦特/平方米）
202612081730,滘西洲,700,500,200
202612081730,京士柏,600,400,200
202612081700,京士柏,10,5,5
`;

const weatherJson = {
  updateTime: '2026-12-08T17:30:00+08:00',
  temperature: { data: [{ place: 'Hong Kong Observatory', value: 26 }, { place: 'King\'s Park', value: 25 }] },
  humidity: { recordTime: '2026-12-08T17:30:00+08:00', data: [{ place: 'Hong Kong Observatory', value: 88 }] },
};

test('CSV parser takes the latest minute and averages stations', () => {
  const parsed = parseSolarCsv(csv);
  assert.equal(parsed.observedAt, '2026-12-08T17:30:00+08:00');
  assert.equal(parsed.direct, 450);
  assert.equal(parsed.diffuse, 200);
});

test('weather JSON parser prefers the Observatory station', () => {
  const parsed = parseWeatherJson(weatherJson);
  assert.equal(parsed.temperatureC, 26);
  assert.equal(parsed.relativeHumidity, 88);
});

test('snapshot contains all required fields', () => {
  const snapshot = buildSnapshot(csv, weatherJson, '2026-12-08T17:31:00Z');
  assert.equal(snapshot.directRadiationWm2, 450);
  assert.equal(snapshot.diffuseRadiationWm2, 200);
  assert.equal(snapshot.temperatureC, 26);
  assert.match(snapshot.source.radiation, /solar/);
});

test('refresh keeps the previous snapshot when HKO fails', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'cowalk-weather-'));
  const target = join(dir, 'weather-latest.json');
  await writeFile(target, '{"previous":true}\n', 'utf8');
  const failingFetch = async () => {
    throw new Error('network down');
  };
  const result = await refreshWeather(target, failingFetch as unknown as typeof fetch);
  assert.equal(result.updated, false);
  assert.equal(await readFile(target, 'utf8'), '{"previous":true}\n');
});

test('refresh writes a complete snapshot on success', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'cowalk-weather-'));
  const target = join(dir, 'weather-latest.json');
  const fakeFetch = async (url: string | URL | Request) => {
    const text = String(url) === SOLAR_CSV_URL ? csv : JSON.stringify(weatherJson);
    return new Response(text, { status: 200 });
  };
  const result = await refreshWeather(target, fakeFetch as unknown as typeof fetch);
  assert.equal(result.updated, true);
  const saved = JSON.parse(await readFile(target, 'utf8')) as { temperatureC: number };
  assert.equal(saved.temperatureC, 26);
});
