/**
 * D1 -> versioned community_<district>.json + community-manifest.json.
 * Input is the JSON printed by `wrangler d1 execute --remote --json`.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

export interface RouteRow {
  id: string;
  district: string;
  node_ids: string;
  tags?: string | null;
  status: string;
  likes?: number | string | null;
  like_count?: number | string | null;
  expiry_reports?: number | string | null;
  verified_at?: string | null;
  created_at?: string | null;
}

export interface CommunityFile {
  version: number;
  district: string;
  generatedAt: string;
  routes: Array<{
    id: string;
    nodeIds: string[];
    tags: string[];
    heat: number;
    verifiedAt: string | null;
  }>;
}

export interface CommunityManifest {
  generatedAt: string;
  districts: Record<string, { version: number; file: string }>;
}

export const DISTRICT_IDS = ['ssp', 'mongkok'] as const;

function count(value: number | string | null | undefined): number {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
}

export function normalizeRows(input: unknown): RouteRow[] {
  if (Array.isArray(input)) {
    const first = input[0] as { results?: unknown } | undefined;
    if (first && Array.isArray(first.results)) return input.flatMap((item) => normalizeRows((item as { results: unknown }).results));
    return input as RouteRow[];
  }
  if (input && typeof input === 'object' && 'results' in input) {
    return normalizeRows((input as { results: unknown }).results);
  }
  return [];
}

export function isPublishable(row: RouteRow): boolean {
  return row.status === 'verified' && count(row.expiry_reports) < 3;
}

function heat(row: RouteRow): number {
  return count(row.likes ?? row.like_count) - count(row.expiry_reports);
}

function parseList(value: string | null | undefined): string[] {
  if (!value) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return value.split('|').filter(Boolean);
  }
}

export function buildCommunityFiles(
  rows: RouteRow[],
  previous: CommunityManifest | null,
  generatedAt: string,
): { files: Map<string, CommunityFile>; manifest: CommunityManifest } {
  const groups = new Map<string, RouteRow[]>();
  // Known districts (and previously published ones) always get a file, even when empty.
  for (const district of [...DISTRICT_IDS, ...Object.keys(previous?.districts ?? {})]) groups.set(district, []);
  for (const row of rows.filter(isPublishable)) {
    const list = groups.get(row.district) ?? [];
    list.push(row);
    groups.set(row.district, list);
  }

  const files = new Map<string, CommunityFile>();
  const districts: CommunityManifest['districts'] = {};
  for (const [district, list] of groups) {
    const version = (previous?.districts[district]?.version ?? 0) + 1;
    const routes = list
      .slice()
      .sort((a, b) => heat(b) - heat(a) || String(b.verified_at ?? '').localeCompare(String(a.verified_at ?? '')))
      .map((row) => ({
        id: row.id,
        nodeIds: parseList(row.node_ids),
        tags: parseList(row.tags),
        heat: heat(row),
        verifiedAt: row.verified_at ?? null,
      }));
    files.set(
      district,
      { version, district, generatedAt, routes },
    );
    districts[district] = { version, file: `community_${district}.json` };
  }
  return { files, manifest: { generatedAt, districts } };
}

export async function exportCommunity(
  inputPath: string,
  outDir = 'public',
  now = new Date(),
): Promise<CommunityManifest> {
  const raw = await readFile(resolve(inputPath), 'utf8');
  const rows = normalizeRows(JSON.parse(raw) as unknown);
  const manifestPath = resolve(outDir, 'community-manifest.json');
  const previous = await readFile(manifestPath, 'utf8').then((text) => JSON.parse(text) as CommunityManifest).catch(() => null);
  const generatedAt = now.toISOString();
  const { files, manifest } = buildCommunityFiles(rows, previous, generatedAt);

  await mkdir(resolve(outDir), { recursive: true });
  for (const [district, file] of files) {
    await writeFile(resolve(outDir, `community_${district}.json`), `${JSON.stringify(file, null, 2)}\n`, 'utf8');
  }
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  return manifest;
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop() ?? '')) {
  const inputIndex = process.argv.indexOf('--input');
  const outIndex = process.argv.indexOf('--out-dir');
  const input = inputIndex >= 0 ? process.argv[inputIndex + 1] : undefined;
  if (!input) throw new Error('usage: export-community --input <d1-rows.json> [--out-dir public]');
  const manifest = await exportCommunity(input, outIndex >= 0 ? process.argv[outIndex + 1] : 'public');
  console.log(`community manifest written with ${Object.keys(manifest.districts)} districts`);
}
