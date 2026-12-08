import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildUploadPayload, hourBucket, snapToNodes, trimTrack } from '../../web/src/privacy.ts';

const nodes = [
  { id: 'n0', x: 0, y: 0 },
  { id: 'n1', x: 100, y: 0 },
  { id: 'n2', x: 200, y: 0 },
  { id: 'n3', x: 300, y: 0 },
];

test('trim drops at least 250 m from both ends', () => {
  const extended = Array.from({ length: 8 }, (_, index) => ({ x: index * 100, y: 0 }));
  const trimmed = trimTrack(extended, 250);
  assert.ok(trimmed.length < extended.length);
  assert.ok(trimmed.length >= 2);
  assert.ok(trimmed[0]!.x >= 100);
});

test('short tracks are rejected', () => {
  assert.deepEqual(trimTrack([{ x: 0, y: 0 }, { x: 10, y: 0 }], 250), []);
});

test('snapping keeps node ids and removes consecutive duplicates', () => {
  const snapped = snapToNodes(
    [{ x: 5, y: 2 }, { x: 105, y: 1 }, { x: 205, y: 0 }],
    nodes,
  );
  assert.deepEqual(snapped, ['n0', 'n1', 'n2']);
});

test('hour bucket uses Hong Kong time', () => {
  assert.equal(hourBucket(new Date('2026-12-08T12:30:00Z')), '2026-12-08T20');
});

test('upload payload has no coordinates, exact timestamps or device id', () => {
  const extended = Array.from({ length: 8 }, (_, index) => ({ id: `n${index}`, x: index * 100, y: 0 }));
  const track = extended.map((node) => ({ x: node.x, y: node.y }));
  const payload = buildUploadPayload({
    track,
    nodes: extended,
    district: 'ssp',
    date: new Date('2026-12-08T12:30:00Z'),
    deviceToken: 'pseudonymous-token',
  });
  assert.ok(payload);
  assert.deepEqual(payload.nodeIds, ['n3', 'n4']);
  assert.equal(payload.hourBucket, '2026-12-08T20');
  const keys = Object.keys(payload);
  for (const forbidden of ['lat', 'lng', 'timestamp', 'deviceId']) {
    assert.ok(!keys.includes(forbidden));
  }
});
