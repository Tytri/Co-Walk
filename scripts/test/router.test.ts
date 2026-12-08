import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FLAG, encodeEdges, decodeEdges, type Edge, type RegionNode } from '../../scripts/src/schema.ts';
import { buildGraphFromDecoded, findCoolRoute } from '../../web/src/router.ts';

const date = new Date('2026-06-21T14:00:00+08:00');
const weather = { temperatureC: 33, directRadiationWm2: 600, diffuseRadiationWm2: 80 };
const base = { stepFree: false, date, weather, lat: 22.33, lng: 114.17 };

function region(
  nodes: RegionNode[],
  links: Array<[number, number]>,
  edges: Edge[],
): { nodes: RegionNode[]; links: Array<[number, number]>; edges: Edge[] } {
  return { nodes, links, edges: decodeEdges(encodeEdges(edges)) };
}

function sunny(len: number, flags = 0): Edge {
  return { len, svf: 0.8, shade: Array.from({ length: 4 }, () => [0, 0]), flags };
}

function shaded(len: number, flags = FLAG.STEP_FREE): Edge {
  return { len, svf: 0.8, shade: Array.from({ length: 4 }, () => [1, 1]), flags };
}

function twoRouteGraph() {
  return buildGraphFromDecoded([
    region(
      [
        { id: 'a', x: 0, y: 0 },
        { id: 'b', x: 100, y: 0 },
        { id: 'c', x: 0, y: 100 },
        { id: 'd', x: 100, y: 100 },
      ],
      [[0, 1], [1, 3], [0, 2], [2, 3]],
      [sunny(100), sunny(100), shaded(150), shaded(150)],
    ),
  ]);
}

test('shaded detour beats the shorter sunlit route under heat cost', () => {
  const result = findCoolRoute(twoRouteGraph(), { ...base, startId: 'a', endId: 'd' });
  assert.ok(result);
  assert.deepEqual(result.nodeIds, ['a', 'c', 'd']);
  assert.equal(result.distance, 300);
});

test('step-free preference excludes stairs even when shorter', () => {
  const result = findCoolRoute(twoRouteGraph(), { ...base, stepFree: true, startId: 'a', endId: 'd' });
  assert.ok(result);
  assert.deepEqual(result.nodeIds, ['a', 'c', 'd']);
});

test('red alert prefers a longer indoor air-conditioned route', () => {
  const graph = buildGraphFromDecoded([
    region(
      [
        { id: 'a', x: 0, y: 0 },
        { id: 'b', x: 100, y: 0 },
        { id: 'c', x: 0, y: 100 },
        { id: 'd', x: 100, y: 100 },
      ],
      [[0, 1], [1, 3], [0, 2], [2, 3]],
      [
        sunny(100),
        sunny(100),
        { len: 300, svf: 0.2, shade: Array.from({ length: 4 }, () => [1, 1]), flags: FLAG.INDOOR | FLAG.AIR_CONDITIONED | FLAG.STEP_FREE },
        shaded(300),
      ],
    ),
  ]);
  const result = findCoolRoute(graph, { ...base, startId: 'a', endId: 'd' });
  assert.ok(result);
  assert.deepEqual(result.nodeIds, ['a', 'c', 'd']);
});

test('regions sharing a node id are stitched into one graph', () => {
  const graph = buildGraphFromDecoded([
    region([{ id: 'a', x: 0, y: 0 }, { id: 'b', x: 100, y: 0 }], [[0, 1]], [shaded(100)]),
    region([{ id: 'b', x: 100, y: 0 }, { id: 'c', x: 200, y: 0 }], [[0, 1]], [shaded(100)]),
  ]);
  const result = findCoolRoute(graph, { ...base, startId: 'a', endId: 'c' });
  assert.ok(result);
  assert.deepEqual(result.nodeIds, ['a', 'b', 'c']);
});

test('missing node returns null', () => {
  assert.equal(findCoolRoute(twoRouteGraph(), { ...base, startId: 'a', endId: 'missing' }), null);
});
