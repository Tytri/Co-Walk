/**
 * Dev-time region builder.
 * DEFAULT uses deterministic fixtures so the pipeline is runnable before the
 * real 3D-BIT00 / pedestrian-network feeds are connected. Pass --csdi to pull
 * the CSDI indoor corridors as well.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { LANDS_ATTRIBUTION, fetchVenueFeatures, fetchVenues, toIndoorSegments } from './csdi.js';
import type { Pt } from './geometry.js';
import { FLAG, chunkRegion, type Edge, type Link, type RegionNode } from './schema.js';
import { isFeatureCollection, readBuildings, readPaths } from './sources.js';
import { computeEdge, timeSlots, type Building, type ComputedEdge, type PathEdge } from './terrain.js';

export interface DistrictConfig {
  id: string;
  name: string;
  lat: number;
  lng: number;
}

export const DISTRICTS: DistrictConfig[] = [
  { id: 'ssp', name: '深水埗', lat: 22.3305, lng: 114.1545 },
  { id: 'mongkok', name: '旺角', lat: 22.3193, lng: 114.1694 },
];

export interface RegionBuildResult {
  district: string;
  files: string[];
  edges: number;
  attribution: string;
  source: 'geojson' | 'geojson+csdi' | 'fixture' | 'fixture+csdi';
}

function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0xffffffff;
  };
}

function fixtureBuildings(seed: number): Building[] {
  const random = seeded(seed);
  const buildings: Building[] = [];
  for (let i = 0; i < 40; i += 1) {
    const x = random() * 900 - 450;
    const y = random() * 900 - 450;
    const w = 20 + random() * 40;
    const h = 20 + random() * 40;
    buildings.push({
      id: `b-${i}`,
      height: 10 + random() * 50,
      footprint: [
        { x, y },
        { x: x + w, y },
        { x: x + w, y: y + h },
        { x, y: y + h },
      ],
    });
  }
  return buildings;
}

function fixturePaths(): PathEdge[] {
  const paths: PathEdge[] = [];
  const step = 100;
  const count = 10;
  for (let row = 0; row < count; row += 1) {
    for (let col = 0; col < count; col += 1) {
      const from: Pt = { x: (col - 5) * step, y: (row - 5) * step };
      if (col + 1 < count) {
        const to: Pt = { x: (col - 4) * step, y: (row - 5) * step };
        paths.push({
          id: `e-h-${row}-${col}`,
          fromNode: `n-${row}-${col}`,
          toNode: `n-${row}-${col + 1}`,
          from,
          to,
          flags: FLAG.STEP_FREE | (row % 3 === 0 ? FLAG.COVERED : 0),
        });
      }
      if (row + 1 < count) {
        const to: Pt = { x: (col - 5) * step, y: (row - 4) * step };
        paths.push({
          id: `e-v-${row}-${col}`,
          fromNode: `n-${row}-${col}`,
          toNode: `n-${row + 1}-${col}`,
          from,
          to,
          flags: FLAG.STEP_FREE,
        });
      }
    }
  }
  return paths;
}

async function indoorPaths(origin: Pt): Promise<PathEdge[]> {
  const venues = await fetchVenues();
  const paths: PathEdge[] = [];
  for (const venue of venues.slice(0, 2)) {
    const features = await fetchVenueFeatures(venue.venueId);
    const segments = toIndoorSegments(venue.venueId, features);
    segments.slice(0, 200).forEach((segment, index) => {
      paths.push({
        id: `indoor-${venue.venueId}-${index}`,
        fromNode: `indoor-${venue.venueId}-${index}`,
        toNode: `indoor-${venue.venueId}-${index + 1}`,
        from: { x: segment.from.x + origin.x, y: segment.from.y + origin.y },
        to: { x: segment.to.x + origin.x, y: segment.to.y + origin.y },
        flags: FLAG.INDOOR | FLAG.AIR_CONDITIONED | FLAG.STEP_FREE | (segment.level > 1 ? FLAG.SCENIC : 0),
      });
    });
  }
  return paths;
}

export async function buildDistrict(
  district: DistrictConfig,
  options: { withCsdi?: boolean; outDir?: string; buildings?: Building[]; paths?: PathEdge[] } = {},
): Promise<RegionBuildResult> {
  const buildings = options.buildings ?? fixtureBuildings(district.id === 'ssp' ? 7 : 13);
  const paths = options.paths ? [...options.paths] : fixturePaths();
  if (options.withCsdi) paths.push(...(await indoorPaths({ x: 0, y: 0 })));

  const slots = timeSlots();
  const computed: ComputedEdge[] = paths.map((path) => computeEdge(path, buildings, slots, district.lat, district.lng));
  const edges: Edge[] = computed.map((item) => item.edge);
  const coords = new Map<string, Pt>();
  for (const path of paths) {
    coords.set(path.fromNode, path.from);
    coords.set(path.toNode, path.to);
  }
  const nodeIds = Array.from(new Set(paths.flatMap((path) => [path.fromNode, path.toNode])));
  const nodes: RegionNode[] = nodeIds.map((id) => ({ id, ...(coords.get(id) ?? { x: 0, y: 0 }) }));
  const index = new Map(nodeIds.map((id, i) => [id, i]));
  const links: Link[] = paths.map((path) => [index.get(path.fromNode)!, index.get(path.toNode)!]);

  const generatedAt = new Date().toISOString();
  const files = chunkRegion(
    edges,
    links,
    {
      district: district.id,
      attribution: LANDS_ATTRIBUTION,
      generatedAt,
    },
    nodes,
  );

  const outDir = resolve(options.outDir ?? 'public/regions');
  await mkdir(outDir, { recursive: true });
  const written: string[] = [];
  for (const file of files) {
    const name = file.meta.chunks === 1 ? `${district.id}.json` : `${district.id}-${file.meta.chunk}.json`;
    await writeFile(resolve(outDir, name), `${JSON.stringify(file)}\n`, 'utf8');
    written.push(name);
  }
  return {
    district: district.id,
    files: written,
    edges: edges.length,
    attribution: LANDS_ATTRIBUTION,
    source: options.buildings && options.paths
      ? options.withCsdi ? 'geojson+csdi' : 'geojson'
      : options.withCsdi ? 'fixture+csdi' : 'fixture',
  };
}

export async function writeRegionManifest(results: RegionBuildResult[], outDir = 'public/regions'): Promise<void> {
  await mkdir(resolve(outDir), { recursive: true });
  await writeFile(
    resolve(outDir, 'manifest.json'),
    `${JSON.stringify({
      generatedAt: new Date().toISOString(),
      attribution: LANDS_ATTRIBUTION,
      districts: Object.fromEntries(results.map((result) => [result.district, { files: result.files }])),
    })}\n`,
    'utf8',
  );
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop() ?? '')) {
  const arg = (name: string): string | undefined => {
    const index = process.argv.indexOf(name);
    return index >= 0 ? process.argv[index + 1] : undefined;
  };
  const withCsdi = process.argv.includes('--csdi');
  const buildingsFile = arg('--buildings');
  const pathsFile = arg('--paths');
  const outDir = arg('--out-dir') ?? 'public/regions';
  const loadCollection = async (file: string) => {
    const parsed: unknown = JSON.parse(await readFile(resolve(file), 'utf8'));
    if (!isFeatureCollection(parsed)) throw new Error(`${file} is not a GeoJSON FeatureCollection`);
    return parsed;
  };

  const results: RegionBuildResult[] = [];
  for (const district of DISTRICTS) {
    const buildings = buildingsFile ? readBuildings(await loadCollection(buildingsFile), district) : undefined;
    const paths = pathsFile ? readPaths(await loadCollection(pathsFile), district) : undefined;
    const result = await buildDistrict(district, { withCsdi, buildings, paths, outDir });
    results.push(result);
    console.warn(
      `${result.district}: ${result.edges} edges -> ${result.files.join(', ')} (${result.source}, attribution: ${result.attribution})`,
    );
  }
  await writeRegionManifest(results, outDir);
  if (!buildingsFile || !pathsFile) {
    console.warn('FIXTURE MODE: pass --buildings <3D-BIT00.geojson> --paths <network.geojson> to use real feeds.');
  }
}
