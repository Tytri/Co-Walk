/** Upload sanitisation: trim, snap to network nodes, coarse hour bucket. */

export interface LocalPoint {
  x: number;
  y: number;
}

export interface NodeLike {
  id: string;
  x: number;
  y: number;
}

export interface UploadPayload {
  district: string;
  nodeIds: string[];
  hourBucket: string;
  deviceToken: string;
  photo?: string;
  text?: string;
}

function distance(a: LocalPoint, b: LocalPoint): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

/** Drops the first and last 250 metres of a track. */
export function trimTrack(points: LocalPoint[], meters = 250): LocalPoint[] {
  if (points.length < 2) return [];
  let from = 0;
  let accumulated = 0;
  while (from < points.length - 1 && accumulated < meters) {
    accumulated += distance(points[from]!, points[from + 1]!);
    from += 1;
  }
  let to = points.length - 1;
  accumulated = 0;
  while (to > from && accumulated < meters) {
    accumulated += distance(points[to]!, points[to - 1]!);
    to -= 1;
  }
  const trimmed = points.slice(from, to + 1);
  return trimmed.length >= 2 ? trimmed : [];
}

/** Snaps points to known node IDs within a radius; consecutive duplicates are removed. */
export function snapToNodes(points: LocalPoint[], nodes: NodeLike[], radiusM = 30): string[] {
  const ids: string[] = [];
  for (const point of points) {
    let nearest: NodeLike | undefined;
    let best = radiusM;
    for (const node of nodes) {
      const d = distance(point, node);
      if (d <= best) {
        best = d;
        nearest = node;
      }
    }
    if (nearest && ids[ids.length - 1] !== nearest.id) ids.push(nearest.id);
  }
  return ids;
}

/** Hong Kong is UTC+8 and has no DST. */
export function hourBucket(date: Date): string {
  const shifted = new Date(date.getTime() + 8 * 60 * 60 * 1000);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}T${pad(shifted.getUTCHours())}`;
}

export function buildUploadPayload(options: {
  track: LocalPoint[];
  nodes: NodeLike[];
  district: string;
  date: Date;
  deviceToken: string;
  photo?: string;
  text?: string;
  trimMeters?: number;
}): UploadPayload | null {
  const trimmed = trimTrack(options.track, options.trimMeters ?? 250);
  const nodeIds = snapToNodes(trimmed, options.nodes);
  if (nodeIds.length < 2) return null;
  return {
    district: options.district,
    nodeIds,
    hourBucket: hourBucket(options.date),
    deviceToken: options.deviceToken,
    ...(options.photo ? { photo: options.photo } : {}),
    ...(options.text ? { text: options.text } : {}),
  };
}
