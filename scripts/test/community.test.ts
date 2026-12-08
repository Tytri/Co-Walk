import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildCommunityFiles,
  isPublishable,
  normalizeRows,
  type CommunityManifest,
  type RouteRow,
} from '../src/export-community.ts';

const rows: RouteRow[] = [
  { id: 'r1', district: 'ssp', node_ids: '["a","b"]', tags: '["shaded"]', status: 'verified', likes: 5, expiry_reports: 1, verified_at: '2026-12-08T10:00:00Z' },
  { id: 'r2', district: 'ssp', node_ids: '["c","d"]', tags: '["park"]', status: 'verified', likes: 8, expiry_reports: 0, verified_at: '2026-12-08T11:00:00Z' },
  { id: 'r3', district: 'ssp', node_ids: '["e","f"]', status: 'verified', likes: 99, expiry_reports: 3, verified_at: '2026-12-08T11:30:00Z' },
  { id: 'r4', district: 'mongkok', node_ids: '["g","h"]', status: 'pending', likes: 4, expiry_reports: 0 },
];

test('normalizes wrangler --json nesting and filters publishable rows', () => {
  const normalized = normalizeRows([{ results: rows }]);
  assert.equal(normalized.length, 4);
  assert.equal(rows.filter(isPublishable).length, 2);
  assert.ok(!rows.filter(isPublishable).some((row) => row.id === 'r3'));
});

test('exports sorted verified routes and empty files for empty districts', () => {
  const { files, manifest } = buildCommunityFiles(rows, null, '2026-12-08T12:00:00Z');
  assert.deepEqual(files.get('ssp')!.routes.map((route) => route.id), ['r2', 'r1']);
  assert.equal(files.get('mongkok')!.routes.length, 0);
  assert.equal(manifest.districts.ssp!.version, 1);
});

test('versions increase on consecutive exports', () => {
  const first = buildCommunityFiles(rows, null, '2026-12-08T12:00:00Z');
  const second = buildCommunityFiles(rows, first.manifest as CommunityManifest, '2026-12-08T13:00:00Z');
  assert.equal(second.manifest.districts.ssp!.version, 2);
  assert.equal(second.files.get('ssp')!.version, 2);
});

test('delisted route disappears after its third expiry report', () => {
  const changed = rows.map((row) => (row.id === 'r1' ? { ...row, expiry_reports: 3 } : row));
  const { files } = buildCommunityFiles(changed, null, '2026-12-08T12:00:00Z');
  assert.ok(!files.get('ssp')!.routes.some((route) => route.id === 'r1'));
});
