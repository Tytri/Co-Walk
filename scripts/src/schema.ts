/**
 * 12-byte fixed-width edge schema + Base64 region container.
 * Shared by preprocessing and the phone client.
 * Node/link metadata is stored separately so the measurement payload stays 12 bytes.
 */

export const EDGE_BYTES = 12;
export const SHADE_SLOTS = 4;
export const SHADE_SIDES = 2;
export const REGION_BUDGET_BYTES = 250 * 1024;

export const FLAG = {
  COVERED: 1 << 0,
  AIR_CONDITIONED: 1 << 1,
  STEP_FREE: 1 << 2,
  INDOOR: 1 << 3,
  SCENIC: 1 << 4,
} as const;

export interface Edge {
  len: number;
  svf: number;
  shade: number[][];
  flags: number;
}

export interface RegionNode {
  id: string;
  x: number;
  y: number;
}

export type Link = [number, number];

export interface RegionMeta {
  district: string;
  chunk: number;
  chunks: number;
  attribution: string;
  generatedAt: string;
}

export interface RegionFile {
  version: 2;
  meta: RegionMeta;
  nodes: RegionNode[];
  links: Link[];
  edgesBase64: string;
}

function q8(value: number): number {
  const n = Number.isFinite(value) ? Math.round(value * 255) : 0;
  return Math.max(0, Math.min(255, n));
}

function d8(value: number): number {
  return value / 255;
}

function shadeAt(edge: Edge, slot: number, side: number): number {
  return q8(edge.shade[slot]?.[side] ?? 0);
}

export function encodeEdge(edge: Edge): Uint8Array {
  const bytes = new Uint8Array(EDGE_BYTES);
  const view = new DataView(bytes.buffer);
  const len = Number.isFinite(edge.len) ? Math.round(edge.len) : 0;
  view.setUint16(0, Math.max(0, Math.min(65535, len)), true);
  bytes[2] = q8(edge.svf);
  for (let slot = 0; slot < SHADE_SLOTS; slot += 1) {
    for (let side = 0; side < SHADE_SIDES; side += 1) {
      bytes[3 + slot * SHADE_SIDES + side] = shadeAt(edge, slot, side);
    }
  }
  bytes[11] = Math.max(0, Math.min(255, Math.round(edge.flags))) & 0xff;
  return bytes;
}

export function decodeEdge(bytes: Uint8Array, offset = 0): Edge {
  if (bytes.length - offset < EDGE_BYTES) throw new Error('edge buffer too short');
  const view = new DataView(bytes.buffer, bytes.byteOffset + offset, EDGE_BYTES);
  const len = view.getUint16(0, true);
  const svf = d8(bytes[offset + 2] ?? 0);
  const shade: number[][] = [];
  for (let slot = 0; slot < SHADE_SLOTS; slot += 1) {
    const sides: number[] = [];
    for (let side = 0; side < SHADE_SIDES; side += 1) {
      sides.push(d8(bytes[offset + 3 + slot * SHADE_SIDES + side] ?? 0));
    }
    shade.push(sides);
  }
  return { len, svf, shade, flags: bytes[offset + 11] ?? 0 };
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return btoa(binary);
}

function fromBase64(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function encodeEdges(edges: Edge[]): string {
  const bytes = new Uint8Array(edges.length * EDGE_BYTES);
  edges.forEach((edge, index) => bytes.set(encodeEdge(edge), index * EDGE_BYTES));
  return toBase64(bytes);
}

export function decodeEdges(base64: string): Edge[] {
  const bytes = fromBase64(base64);
  if (bytes.length % EDGE_BYTES !== 0) {
    throw new Error(`invalid region payload: ${bytes.length} bytes is not a multiple of ${EDGE_BYTES}`);
  }
  const edges: Edge[] = [];
  for (let offset = 0; offset < bytes.length; offset += EDGE_BYTES) edges.push(decodeEdge(bytes, offset));
  return edges;
}

function serializedSize(file: RegionFile): number {
  return new TextEncoder().encode(JSON.stringify(file)).length;
}

/**
 * Splits edges and their matching links so each serialized file stays under budget.
 * The full node table is repeated in every chunk; it is small compared to edges.
 */
export function chunkRegion(
  edges: Edge[],
  links: Link[],
  meta: Omit<RegionMeta, 'chunk' | 'chunks'>,
  nodes: RegionNode[],
  budget = REGION_BUDGET_BYTES,
): RegionFile[] {
  if (edges.length === 0) {
    return [{ version: 2, meta: { ...meta, chunk: 0, chunks: 1 }, nodes, links: [], edgesBase64: '' }];
  }

  const perEdge = 16; // 12 bytes -> 16 base64 chars
  const probe: RegionFile = {
    version: 2,
    meta: { ...meta, chunk: 0, chunks: 1 },
    nodes: [],
    links: [],
    edgesBase64: '',
  };
  let maxPerChunk = Math.max(1, Math.floor((budget - serializedSize(probe) - 64) / perEdge));

  for (let attempt = 0; attempt < 6; attempt += 1) {
    const count = Math.ceil(edges.length / maxPerChunk);
    const result: RegionFile[] = [];
    for (let chunk = 0; chunk < count; chunk += 1) {
      const start = chunk * maxPerChunk;
      const end = Math.min(start + maxPerChunk, edges.length);
      const slice = links.slice(start, end);
      // Only ship nodes referenced by this chunk, remapped to local indices.
      const used = Array.from(new Set(slice.flat())).sort((a, b) => a - b);
      const remap = new Map(used.map((original, local) => [original, local]));
      const localNodes = used.map((original) => nodes[original]).filter((node): node is RegionNode => Boolean(node));
      const localLinks = slice.map(([a, b]) => [remap.get(a)!, remap.get(b)!] as Link);
      result.push({
        version: 2,
        meta: { ...meta, chunk, chunks: count },
        nodes: localNodes,
        links: localLinks,
        edgesBase64: encodeEdges(edges.slice(start, end)),
      });
    }
    if (result.every((file) => serializedSize(file) <= budget)) return result;
    maxPerChunk = Math.max(1, Math.floor(maxPerChunk * 0.7));
  }
  throw new Error('unable to fit region chunk under the size budget');
}
