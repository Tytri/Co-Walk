/** Local A* over decoded region files, with heat-aware edge costs. */
import { FLAG, type Edge, type RegionNode } from '../../scripts/src/schema.ts';
import { computeMrt, type Risk, type WeatherInput } from './mrt.ts';

export interface Graph {
  nodes: RegionNode[];
  links: Array<[number, number]>;
  edges: Edge[];
}

export interface RouteOptions {
  startId: string;
  endId: string;
  date: Date;
  weather: WeatherInput;
  lat: number;
  lng: number;
  stepFree: boolean;
}

export interface RouteResult {
  nodeIds: string[];
  coords: Array<{ x: number; y: number }>;
  distance: number;
  maxMrt: number;
  risk: Risk;
}

interface Arc {
  to: number;
  edgeIndex: number;
  side: 0 | 1;
}

/** Region files are decoded first; graph building itself stays pure. */
export function buildGraphFromDecoded(
  regions: Array<{ nodes: RegionNode[]; links: Array<[number, number]>; edges: Edge[] }>,
): Graph {
  const graph: Graph = { nodes: [], links: [], edges: [] };
  const byId = new Map<string, number>();
  for (const region of regions) {
    const localIndex = new Map<number, number>();
    for (const [original, node] of region.nodes.entries()) {
      if (!byId.has(node.id)) {
        byId.set(node.id, graph.nodes.length);
        graph.nodes.push(node);
      }
      localIndex.set(original, byId.get(node.id)!);
    }
    region.links.forEach(([from, to], index) => {
      const a = localIndex.get(from);
      const b = localIndex.get(to);
      if (a === undefined || b === undefined) return;
      graph.links.push([a, b]);
      graph.edges.push(region.edges[index]!);
    });
  }
  return graph;
}

export function findCoolRoute(graph: Graph, options: RouteOptions): RouteResult | null {
  const start = graph.nodes.findIndex((node) => node.id === options.startId);
  const goal = graph.nodes.findIndex((node) => node.id === options.endId);
  if (start < 0 || goal < 0) return null;

  const adjacency = new Map<number, Arc[]>();
  graph.links.forEach(([from, to], index) => {
    const forward = adjacency.get(from) ?? [];
    forward.push({ to, edgeIndex: index, side: 0 });
    adjacency.set(from, forward);
    const backward = adjacency.get(to) ?? [];
    backward.push({ to: from, edgeIndex: index, side: 1 });
    adjacency.set(to, backward);
  });

  const heuristic = (index: number): number => {
    const node = graph.nodes[index]!;
    const target = graph.nodes[goal]!;
    return Math.hypot(target.x - node.x, target.y - node.y);
  };

  const gScore = new Map<number, number>([[start, 0]]);
  const cameFrom = new Map<number, { from: number; arc: Arc }>();
  const open = new Set<number>([start]);
  const riskByNode = new Map<number, Risk>();

  while (open.size > 0) {
    let current = -1;
    let best = Infinity;
    for (const candidate of open) {
      const score = (gScore.get(candidate) ?? Infinity) + heuristic(candidate);
      if (score < best) {
        best = score;
        current = candidate;
      }
    }
    if (current === goal) break;
    open.delete(current);

    for (const arc of adjacency.get(current) ?? []) {
      const edge = graph.edges[arc.edgeIndex]!;
      if (options.stepFree && !(edge.flags & FLAG.STEP_FREE)) continue;
      const heat = computeMrt({
        edge,
        weather: options.weather,
        date: options.date,
        lat: options.lat,
        lng: options.lng,
        side: arc.side,
      });
      let multiplier = 1;
      if (heat.risk === 'red') multiplier = edge.flags & FLAG.AIR_CONDITIONED ? 0.3 : 8;
      else if (heat.risk === 'yellow') multiplier = edge.flags & FLAG.AIR_CONDITIONED ? 0.4 : 2;
      const tentative = (gScore.get(current) ?? Infinity) + edge.len * multiplier;
      if (tentative < (gScore.get(arc.to) ?? Infinity)) {
        cameFrom.set(arc.to, { from: current, arc });
        gScore.set(arc.to, tentative);
        riskByNode.set(arc.to, heat.risk);
        open.add(arc.to);
      }
    }
  }

  if (!cameFrom.has(goal) && start !== goal) return null;
  const path: number[] = [goal];
  let cursor = goal;
  while (cursor !== start) {
    const previous = cameFrom.get(cursor);
    if (!previous) return null;
    cursor = previous.from;
    path.unshift(cursor);
  }

  let distance = 0;
  let maxMrt = 0;
  let risk: Risk = 'normal';
  for (let i = 1; i < path.length; i += 1) {
    const arc = cameFrom.get(path[i]!)!.arc;
    const edge = graph.edges[arc.edgeIndex]!;
    distance += edge.len;
    const heat = computeMrt({
      edge,
      weather: options.weather,
      date: options.date,
      lat: options.lat,
      lng: options.lng,
      side: arc.side,
    });
    maxMrt = Math.max(maxMrt, heat.mrt);
    if (heat.risk === 'red') risk = 'red';
    else if (heat.risk === 'yellow' && risk !== 'red') risk = 'yellow';
  }

  return {
    nodeIds: path.map((index) => graph.nodes[index]!.id),
    coords: path.map((index) => {
      const node = graph.nodes[index]!;
      return { x: node.x, y: node.y };
    }),
    distance,
    maxMrt: Number(maxMrt.toFixed(1)),
    risk: riskByNode.get(goal) ?? risk,
  };
}
