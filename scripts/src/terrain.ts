/**
 * Dev-time terrain preprocessing: sky view factor and four-slot, two-side shade.
 * Heights come from 3D-BIT00; indoor corridors come from CSDI (see csdi.ts).
 */
import suncalc from 'suncalc';
import { bearing, distance, segmentIntersectionDistance, type Pt } from './geometry.js';
import type { Edge } from './schema.js';

export interface Building {
  id: string;
  height: number;
  footprint: Pt[];
}

export interface PathEdge {
  id: string;
  fromNode: string;
  toNode: string;
  from: Pt;
  to: Pt;
  flags: number;
}

export interface ComputedEdge {
  path: PathEdge;
  edge: Edge;
}

const RAY_LENGTH_M = 500;
const SIDE_OFFSET_M = 3;
const SECTORS = 8;

export function solarPosition(date: Date, lat: number, lng: number): {
  altitudeDeg: number;
  bearingDeg: number;
} {
  const position = suncalc.getPosition(date, lat, lng);
  const altitudeDeg = (position.altitude * 180) / Math.PI;
  // suncalc azimuth is measured from south, positive westward.
  const bearingDeg = (((position.azimuth * 180) / Math.PI + 180) % 360 + 360) % 360;
  return { altitudeDeg, bearingDeg };
}

function rayDirection(bearingDeg: number): Pt {
  const radians = (bearingDeg * Math.PI) / 180;
  return { x: Math.sin(radians), y: Math.cos(radians) };
}

function angularDifference(a: number, b: number): number {
  const diff = Math.abs(a - b) % 360;
  return Math.min(diff, 360 - diff);
}

/** Coarse SVF approximation from the highest horizon angle in each of 8 sectors. */
export function skyViewFactor(point: Pt, buildings: Building[], maxDistanceM = 200): number {
  let total = 0;
  for (let sector = 0; sector < SECTORS; sector += 1) {
    const direction = (sector * 360) / SECTORS;
    let maxAngle = 0;
    for (const building of buildings) {
      if (building.height <= 0) continue;
      for (let i = 0; i < building.footprint.length; i += 1) {
        const a = building.footprint[i]!;
        const b = building.footprint[(i + 1) % building.footprint.length]!;
        const from = rayDirection(direction);
        const end = { x: point.x + from.x * maxDistanceM, y: point.y + from.y * maxDistanceM };
        const hit = segmentIntersectionDistance(point, end, a, b);
        if (hit === null || hit > maxDistanceM) continue;
        if (angularDifference(bearing(point, a), direction) > 45) continue;
        maxAngle = Math.max(maxAngle, Math.atan2(building.height, Math.max(hit, 1)));
      }
    }
    total += Math.cos(maxAngle) ** 2;
  }
  return Math.max(0, Math.min(1, total / SECTORS));
}

/** 1 when a building blocks the direct sun ray, 0 otherwise. */
export function shadeFraction(
  point: Pt,
  sun: { altitudeDeg: number; bearingDeg: number },
  buildings: Building[],
): number {
  if (sun.altitudeDeg <= 0) return 0;
  const direction = rayDirection(sun.bearingDeg);
  const end = {
    x: point.x + direction.x * RAY_LENGTH_M,
    y: point.y + direction.y * RAY_LENGTH_M,
  };
  const altitude = (sun.altitudeDeg * Math.PI) / 180;
  for (const building of buildings) {
    if (building.height <= 0) continue;
    for (let i = 0; i < building.footprint.length; i += 1) {
      const a = building.footprint[i]!;
      const b = building.footprint[(i + 1) % building.footprint.length]!;
      const hit = segmentIntersectionDistance(point, end, a, b);
      if (hit === null) continue;
      const requiredHeight = hit * Math.tan(altitude);
      if (building.height >= requiredHeight) return 1;
    }
  }
  return 0;
}

function sidePoints(edge: PathEdge): [Pt, Pt] {
  const length = Math.max(distance(edge.from, edge.to), 0.001);
  const dx = (edge.to.x - edge.from.x) / length;
  const dy = (edge.to.y - edge.from.y) / length;
  const mx = (edge.from.x + edge.to.x) / 2;
  const my = (edge.from.y + edge.to.y) / 2;
  return [
    { x: mx - dy * SIDE_OFFSET_M, y: my + dx * SIDE_OFFSET_M },
    { x: mx + dy * SIDE_OFFSET_M, y: my - dx * SIDE_OFFSET_M },
  ];
}

export function computeEdge(
  path: PathEdge,
  buildings: Building[],
  slots: Date[],
  lat: number,
  lng: number,
): ComputedEdge {
  const [left, right] = sidePoints(path);
  const midpoint = { x: (left.x + right.x) / 2, y: (left.y + right.y) / 2 };
  const shade = slots.map((slot) => {
    const sun = solarPosition(slot, lat, lng);
    return [shadeFraction(left, sun, buildings), shadeFraction(right, sun, buildings)];
  });
  return {
    path,
    edge: {
      len: Math.round(distance(path.from, path.to)),
      svf: skyViewFactor(midpoint, buildings),
      shade,
      flags: path.flags,
    },
  };
}

export const DEFAULT_SLOTS = ['08:00', '11:00', '14:00', '17:00'] as const;

/** Slots are built on a reference date in Hong Kong; suncalc handles the DST-free offset. */
export function timeSlots(day = '2026-06-21'): Date[] {
  return DEFAULT_SLOTS.map((time) => new Date(`${day}T${time}:00+08:00`));
}
