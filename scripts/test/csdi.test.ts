import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  LANDS_ATTRIBUTION,
  MAX_RECORDS_PER_REQUEST,
  fetchVenueFeatures,
  fetchVenues,
  toIndoorSegments,
} from '../src/csdi.ts';

test('attribution satisfies the CSDI terms', () => {
  assert.match(LANDS_ATTRIBUTION, /Lands Department/);
  assert.match(LANDS_ATTRIBUTION, /地政總署/);
});

test('venues are read venue-by-venue', async () => {
  const urls: string[] = [];
  const fakeFetch = async (url: string | URL | Request) => {
    urls.push(String(url));
    return new Response(JSON.stringify({ features: [{ properties: { venue_id: 'v1', venue_name: 'Tai Po Market' } }] }), {
      status: 200,
    });
  };
  const venues = await fetchVenues(fakeFetch as unknown as typeof fetch);
  assert.deepEqual(venues, [{ venueId: 'v1', name: 'Tai Po Market' }]);
  assert.equal(urls.length, 1);
  assert.match(urls[0]!, /mtr_venue_polygon/);
});

test('large venue responses are paged at 5000 records with a delay', async () => {
  const pages: number[] = [];
  const fakeFetch = async (url: string | URL | Request) => {
    const params = new URL(String(url)).searchParams;
    const startIndex = Number(params.get('startIndex'));
    pages.push(startIndex);
    const size = startIndex === 0 ? MAX_RECORDS_PER_REQUEST : 1;
    return new Response(JSON.stringify({ features: Array.from({ length: size }, () => ({ properties: {} })) }), {
      status: 200,
    });
  };
  const features = await fetchVenueFeatures('v1', 'mtr_opening_line', fakeFetch as unknown as typeof fetch, 0);
  assert.deepEqual(pages, [0, MAX_RECORDS_PER_REQUEST]);
  assert.equal(features.length, MAX_RECORDS_PER_REQUEST + 1);
});

test('indoor line strings become segments', () => {
  const segments = toIndoorSegments('v1', [
    {
      properties: { level: 2 },
      geometry: { coordinates: [[1, 2], [3, 4], [5, 6]] },
    },
  ]);
  assert.equal(segments.length, 2);
  assert.deepEqual(segments[0]!.from, { x: 1, y: 2 });
  assert.equal(segments[1]!.level, 2);
});
