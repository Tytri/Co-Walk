/**
 * CSDI 3D Indoor MTR Station Map reader (dev-time only).
 * The terms permit redistribution with attribution; requests must be venue-by-venue
 * and each WFS response is capped at 5000 records.
 */
import type { Pt } from './geometry.js';

export const LANDS_ATTRIBUTION = 'Map from Lands Department / 地政總署';
export const CSDI_WFS_BASE = 'https://mapapi.hkmapservice.gov.hk/ogc/wfs/indoor';
export const MAX_RECORDS_PER_REQUEST = 5000;

export interface Venue {
  venueId: string;
  name: string;
}

export interface IndoorSegment {
  venueId: string;
  level: number;
  from: Pt;
  to: Pt;
}

interface WfsFeature {
  properties?: Record<string, unknown>;
  geometry?: { coordinates?: unknown };
}

interface WfsResponse {
  features?: WfsFeature[];
}

function stringify(value: unknown): string {
  return value === undefined || value === null ? '' : String(value);
}

export async function fetchVenues(fetcher: typeof fetch = fetch): Promise<Venue[]> {
  const url = `${CSDI_WFS_BASE}/mtr_venue_polygon?service=WFS&version=1.1.0&request=GetFeature&outputFormat=application%2Fjson`;
  const response = await fetcher(url);
  if (!response.ok) throw new Error(`CSDI venues failed: ${response.status}`);
  const body = (await response.json()) as WfsResponse;
  return (body.features ?? []).map((feature, index) => {
    const properties = feature.properties ?? {};
    return {
      venueId: stringify(properties.venue_id ?? `venue-${index}`),
      name: stringify(properties.venue_name ?? properties.name ?? `venue-${index}`),
    };
  });
}

/** Reads one feature service for one venue, paging at 5000 records with a polite delay. */
export async function fetchVenueFeatures(
  venueId: string,
  feature = 'mtr_opening_line',
  fetcher: typeof fetch = fetch,
  delayMs = 250,
): Promise<WfsFeature[]> {
  const collected: WfsFeature[] = [];
  let startIndex = 0;
  for (;;) {
    const params = new URLSearchParams({
      service: 'WFS',
      version: '1.1.0',
      request: 'GetFeature',
      outputFormat: 'application/json',
      cql_filter: `venue_id='${venueId}'`,
      count: String(MAX_RECORDS_PER_REQUEST),
      startIndex: String(startIndex),
    });
    const response = await fetcher(`${CSDI_WFS_BASE}/${feature}?${params.toString()}`);
    if (!response.ok) throw new Error(`CSDI ${feature} failed: ${response.status}`);
    const body = (await response.json()) as WfsResponse;
    const features = body.features ?? [];
    collected.push(...features);
    if (features.length < MAX_RECORDS_PER_REQUEST) break;
    startIndex += MAX_RECORDS_PER_REQUEST;
    if (delayMs > 0) await new Promise((done) => setTimeout(done, delayMs));
  }
  return collected;
}

/** Converts WFS LineString coordinates into local-metre indoor segments. */
export function toIndoorSegments(venueId: string, features: WfsFeature[]): IndoorSegment[] {
  const segments: IndoorSegment[] = [];
  for (const feature of features) {
    const coordinates = feature.geometry?.coordinates;
    if (!Array.isArray(coordinates) || coordinates.length < 2) continue;
    const points = coordinates
      .filter((pair): pair is number[] => Array.isArray(pair) && pair.length >= 2)
      .map((pair) => ({ x: Number(pair[0]), y: Number(pair[1]) }));
    for (let i = 1; i < points.length; i += 1) {
      const from = points[i - 1]!;
      const to = points[i]!;
      segments.push({
        venueId,
        level: Number(feature.properties?.level ?? 1) || 1,
        from,
        to,
      });
    }
  }
  return segments;
}
