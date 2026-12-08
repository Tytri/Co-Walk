import assert from 'node:assert/strict';
import { test } from 'node:test';
import { computeMrt, interpolateShade } from '../../web/src/mrt.ts';
import type { Edge } from '../../scripts/src/schema.ts';

const date = new Date('2026-06-21T14:00:00+08:00');
const weather = { temperatureC: 33, directRadiationWm2: 600, diffuseRadiationWm2: 80 };
const lat = 22.33;
const lng = 114.17;

function edge(shade: number, flags = 0): Edge {
  return { len: 100, svf: 0.8, shade: Array.from({ length: 4 }, () => [shade, shade]), flags };
}

const input = (e: Edge, at = date, side: 0 | 1 = 0) => computeMrt({ edge: e, weather, date: at, lat, lng, side });

test('unshaded midday edge is red, fully shaded edge is normal', () => {
  assert.equal(input(edge(0)).risk, 'red');
  assert.ok(input(edge(0)).mrt > 50);
  assert.equal(input(edge(1)).risk, 'normal');
  assert.ok(input(edge(1)).mrt < input(edge(0)).mrt);
});

test('45-50°C band produces a yellow warning', () => {
  const result = input(edge(0.8));
  assert.ok(result.mrt > 45 && result.mrt <= 50);
  assert.equal(result.risk, 'yellow');
  assert.match(result.label, /黃色/);
});

test('night-time has no direct sun and stays sensible', () => {
  const night = new Date('2026-06-21T01:00:00+08:00');
  const result = input(edge(0), night);
  assert.equal(result.shade, 0);
  assert.ok(result.mrt > 0 && result.mrt < 40);
  assert.equal(result.risk, 'normal');
});

test('shade interpolates between adjacent slots instead of snapping', () => {
  const e = edge(0);
  e.shade = [
    [0.2, 0.2],
    [0.2, 0.2],
    [0.8, 0.8],
    [0.8, 0.8],
  ];
  const between = new Date('2026-06-21T12:30:00+08:00');
  const value = interpolateShade(e, between, lat, lng, 0);
  assert.ok(value > 0.2 && value < 0.8);
});
