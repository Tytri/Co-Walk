import assert from 'node:assert/strict';
import { test } from 'node:test';
import { localProjector, readBuildings, readPaths } from '../src/sources.ts';

const lat = 22.33;
const lng = 114.17;

test('projector converts longitude/latitude to local metres', () => {
  const project = localProjector(lat, lng);
  const here = project([lng, lat]);
  assert.deepEqual(here, { x: 0, y: 0 });
  assert.ok(project([lng + 0.001, lat]).x > 0);
  assert.ok(project([lng, lat + 0.001]).y > 0);
});

test('3D-BIT00 style polygons become buildings with heights', () => {
  const collection = {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: { id: 'b1', HEIGHT: 60 },
        geometry: {
          type: 'Polygon',
          coordinates: [
            [
              [lng, lat],
              [lng + 0.001, lat],
              [lng + 0.001, lat + 0.001],
              [lng, lat],
            ],
          ],
        },
      },
    ],
  };
  const buildings = readBuildings(collection as never, { lat, lng });
  assert.equal(buildings.length, 1);
  assert.equal(buildings[0]!.height, 60);
  assert.ok(buildings[0]!.footprint.length >= 3);
});

test('pedestrian LineStrings become path edges with flags', () => {
  const collection = {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: { from: 'a', to: 'c', covered: true, air_conditioned: true },
        geometry: { type: 'LineString', coordinates: [[lng, lat], [lng + 0.001, lat]] },
      },
    ],
  };
  const paths = readPaths(collection as never, { lat, lng });
  assert.equal(paths.length, 1);
  assert.equal(paths[0]!.fromNode, 'a');
  assert.ok(paths[0]!.flags & 2);
});
