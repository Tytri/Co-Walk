/** Minimal 2D geometry helpers, in local metres (x east, y north). */

export interface Pt {
  x: number;
  y: number;
}

function cross(a: Pt, b: Pt, c: Pt): number {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

export function segmentsIntersect(p1: Pt, p2: Pt, q1: Pt, q2: Pt): boolean {
  const d1 = cross(p1, p2, q1);
  const d2 = cross(p1, p2, q2);
  const d3 = cross(q1, q2, p1);
  const d4 = cross(q1, q2, p2);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

/** Distance from p1 along the segment p1->p2 to the intersection with q1->q2. */
export function segmentIntersectionDistance(p1: Pt, p2: Pt, q1: Pt, q2: Pt): number | null {
  const dx1 = p2.x - p1.x;
  const dy1 = p2.y - p1.y;
  const dx2 = q2.x - q1.x;
  const dy2 = q2.y - q1.y;
  const denominator = dx1 * dy2 - dy1 * dx2;
  if (denominator === 0) return null;
  const t = ((q1.x - p1.x) * dy2 - (q1.y - p1.y) * dx2) / denominator;
  const u = ((q1.x - p1.x) * dy1 - (q1.y - p1.y) * dx1) / denominator;
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;
  return Math.hypot(dx1, dy1) * t;
}

export function pointInPolygon(point: Pt, polygon: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const a = polygon[i]!;
    const b = polygon[j]!;
    if (
      a.y > point.y !== b.y > point.y &&
      point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x
    ) {
      inside = !inside;
    }
  }
  return inside;
}

export function distance(a: Pt, b: Pt): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

export function bearing(from: Pt, to: Pt): number {
  const radians = Math.atan2(to.x - from.x, to.y - from.y);
  return ((radians * 180) / Math.PI + 360) % 360;
}
