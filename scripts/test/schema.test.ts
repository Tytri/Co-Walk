import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  EDGE_BYTES,
  REGION_BUDGET_BYTES,
  chunkRegion,
  decodeEdge,
  decodeEdges,
  encodeEdge,
  encodeEdges,
  FLAG,
  type Edge,
} from '../src/schema.ts';

const sample: Edge = {
  len: 1234,
  svf: 0.62,
  shade: [
    [0.1, 0.9],
    [0.2, 0.8],
    [0.3, 0.7],
    [0.4, 0.6],
  ],
  flags: FLAG.COVERED | FLAG.STEP_FREE,
};

test('edge is exactly 12 bytes and round-trips within 1/255', () => {
  const bytes = encodeEdge(sample);
  assert.equal(bytes.length, EDGE_BYTES);
  const decoded = decodeEdge(bytes);
  assert.equal(decoded.len, 1234);
  assert.ok(Math.abs(decoded.svf - sample.svf) <= 1 / 255);
  assert.equal(decoded.shade.length, 4);
  for (let slot = 0; slot < 4; slot += 1) {
    for (let side = 0; side < 2; side += 1) {
      assert.ok(Math.abs(decoded.shade[slot]![side]! - sample.shade[slot]![side]!) <= 1 / 255);
    }
  }
  assert.equal(decoded.flags, sample.flags);
});

test('two sides keep different shade values', () => {
  const decoded = decodeEdge(encodeEdge(sample));
  assert.ok(decoded.shade[0]![1]! > decoded.shade[0]![0]!);
});

test('corrupt payload is rejected instead of partially decoded', () => {
  assert.throws(() => decodeEdges('AAAA'), /multiple of 12/);
  assert.equal(decodeEdges(encodeEdges([])).length, 0);
});

test('large region is split so every file stays under 250 KB', () => {
  const edges = Array.from({ length: 20_000 }, (_, index) => ({ ...sample, len: index % 65535 }));
  const links = edges.map((_, index) => [index, index + 1] as [number, number]);
  const nodes = Array.from({ length: 20_001 }, (_, index) => ({ id: `n${index}`, x: index, y: 0 }));
  const files = chunkRegion(
    edges,
    links,
    { district: 'ssp', attribution: 'Map from Lands Department / 地政總署', generatedAt: '2026-12-08T00:00:00Z' },
    nodes,
  );
  assert.ok(files.length > 1);
  const decoded = files.flatMap((file) => decodeEdges(file.edgesBase64));
  assert.equal(decoded.length, edges.length);
  assert.equal(files.flatMap((file) => file.links).length, edges.length);
  for (const file of files) {
    assert.ok(Buffer.byteLength(JSON.stringify(file)) <= REGION_BUDGET_BYTES);
    assert.equal(file.meta.chunks, files.length);
    for (const [from, to] of file.links) {
      assert.ok(from >= 0 && from < file.nodes.length);
      assert.ok(to >= 0 && to < file.nodes.length);
    }
  }
});
