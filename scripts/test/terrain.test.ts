import assert from 'node:assert/strict';
import { test } from 'node:test';
import { shadeFraction, skyViewFactor, solarPosition, computeEdge, timeSlots, type Building, type PathEdge } from '../src/terrain.ts';
import { FLAG } from '../src/schema.ts';

const point = { x: 0, y: 0 };

test('open sky has SVF close to 1', () => {
  assert.ok(skyViewFactor(point, []) > 0.99);
});

test('a tall nearby building lowers SVF', () => {
  const buildings: Building[] = [
    { id: 'b', height: 100, footprint: [{ x: -40, y: 20 }, { x: 40, y: 20 }, { x: 40, y: 60 }, { x: -40, y: 60 }] },
  ];
  assert.ok(skyViewFactor(point, buildings) < 0.9);
});

test('shade depends on solar altitude', () => {
  const buildings: Building[] = [
    { id: 'b', height: 50, footprint: [{ x: -10, y: 20 }, { x: 10, y: 20 }, { x: 10, y: 40 }, { x: -10, y: 40 }] },
  ];
  assert.equal(shadeFraction(point, { altitudeDeg: 45, bearingDeg: 0 }, buildings), 1);
  assert.equal(shadeFraction(point, { altitudeDeg: 80, bearingDeg: 0 }, buildings), 0);
  assert.equal(shadeFraction(point, { altitudeDeg: -5, bearingDeg: 0 }, buildings), 0);
});

test('four slots each keep two sides', () => {
  const path: PathEdge = {
    id: 'e',
    fromNode: 'a',
    toNode: 'b',
    from: { x: 0, y: 0 },
    to: { x: 0, y: 100 },
    flags: FLAG.STEP_FREE,
  };
  const result = computeEdge(path, [], timeSlots(), 22.33, 114.17);
  assert.equal(result.edge.shade.length, 4);
  assert.equal(result.edge.len, 100);
  for (const slot of result.edge.shade) {
    assert.equal(slot.length, 2);
    assert.ok(slot.every((value) => value >= 0 && value <= 1));
  }
});

test('midday sun is above the horizon and midnight is below it in Hong Kong', () => {
  assert.ok(solarPosition(new Date('2026-06-21T12:00:00+08:00'), 22.33, 114.17).altitudeDeg > 0);
  assert.ok(solarPosition(new Date('2026-06-21T00:00:00+08:00'), 22.33, 114.17).altitudeDeg < 0);
});
