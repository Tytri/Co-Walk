/**
 * Generic GeoJSON adapters for 3D-BIT00 building footprints/heights and the
 * pedestrian network. Property names are configurable because the upstream
 * feed schema can change between datasets.
 */
import { FLAG } from './schema.js';
import type { Pt } from './geometry.js';
import type { Building, PathEdge } from './terrain.js';

interface GeoJsonFeature {
  type?: string;
  geometry?: { type?: string; coordinates?: unknown };
  properties?: Record<string, unknown>;
}

export interface GeoJsonCollection {
  type?: string;
  features?: GeoJsonFeature[];
}

export function localProjector(lat: number, lng: number): (point: [number, number]) => Pt {
  const metresPerDegLat = 111_320;
  const metresPerDegLng = 111_320 * Math.cos((lat * Math.PI) / 180);
  return ([longitude, latitude]) => ({
    x: (longitude - lng) * metresPerDegLng,
    y: (latitude - lat) * metresPerDegLat,
  });
}

function ringsOf(geometry: GeoJsonFeature['geometry']): number[][][] {
  const coordinates = geometry?.coordinates;
  if (!Array.isArray(coordinates)) return [];
  // Polygon coordinates are [ring, ...]; MultiPolygon are [polygon, ...].
  if (geometry?.type === 'Polygon') return coordinates as number[][][];
  if (geometry?.type === 'MultiPolygon') return (coordinates as number[][][][]).map((polygon) => polygon[0]!).filter((ring) => Array.isArray(ring));
  return [];
}

function firstNumber(properties: Record<string, unknown>, names: string[]): number {
  for (const name of names) {
    const value = properties[name];
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) return Number(value);
  }
  return 0;
}

export function readBuildings(
  collection: GeoJsonCollection,
  options: { lat: number; lng: number; heightProperty?: string },
): Building[] {
  const project = localProjector(options.lat, options.lng);
  const buildings: Building[] = [];
  for (const [index, feature] of (collection.features ?? []).entries()) {
    const rings = ringsOf(feature.geometry);
    if (rings.length === 0) continue;
    const height = firstNumber(feature.properties ?? {}, [
      options.heightProperty ?? 'height',
      'HEIGHT',
      'building_height',
      'altitude',
    ]);
    buildings.push({
      id: String(feature.properties?.id ?? `building-${index}`),
      height,
      footprint: rings[0]!.filter((pair) => Array.isArray(pair) && pair.length >= 2).map((pair) => project([pair[0]!, pair[1]!])),
    });
  }
  return buildings;
}

function flagsFrom(properties: Record<string, unknown>): number {
  const explicit = firstNumber(properties, ['flags', 'FLAGS']);
  if (explicit) return explicit;
  let flags = FLAG.STEP_FREE;
  if (properties.covered === true || properties.has_roof === true) flags |= FLAG.COVERED;
  if (properties.air_conditioned === true || properties.ac === true) flags |= FLAG.AIR_CONDITIONED;
  if (properties.indoor === true) flags |= FLAG.INDOOR;
  return flags;
}

export function readPaths(
  collection: GeoJsonCollection,
  options: { lat: number; lng: number },
): PathEdge[] {
  const project = localProjector(options.lat, options.lng);
  const paths: PathEdge[] = [];
  for (const [index, feature] of (collection.features ?? []).entries()) {
    const coordinates = feature.geometry?.coordinates;
    if (feature.geometry?.type !== 'LineString' || !Array.isArray(coordinates) || coordinates.length < 2) continue;
    const points = coordinates
      .filter((pair): pair is number[] => Array.isArray(pair) && pair.length >= 2)
      .map((pair) => project([pair[0]!, pair[1]!]));
    const flags = flagsFrom(feature.properties ?? {});
    for (let i = 1; i < points.length; i += 1) {
      paths.push({
        id: String(feature.properties?.id ?? `path-${index}-${i}`),
        fromNode: String(feature.properties?.from ?? `n-${index}-${i - 1}`),
        toNode: String(feature.properties?.to ?? `n-${index}-${i}`),
        from: points[i - 1]!,
        to: points[i]!,
        flags,
      });
    }
  }
  return paths;
}

export function isFeatureCollection(value: unknown): value is GeoJsonCollection {
  return Boolean(value) && typeof value === 'object' && (value as GeoJsonCollection).type === 'FeatureCollection';
}
