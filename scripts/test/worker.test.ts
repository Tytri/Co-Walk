import assert from 'node:assert/strict';
import { test } from 'node:test';
import { handleRequest, type Deps } from '../../worker/src/index.ts';
import type { LandscapeTag, LlmClient } from '../../worker/src/ai.ts';
import type { RouteRecord, Store } from '../../worker/src/store.ts';

class MemoryStore implements Store {
  routes = new Map<string, RouteRecord>();
  verifications = new Set<string>();
  expiry = new Set<string>();
  limits = new Map<string, number>();

  async insertRoute(route: RouteRecord): Promise<void> {
    this.routes.set(route.id, { ...route });
  }
  async getRoute(id: string): Promise<RouteRecord | null> {
    return this.routes.get(id) ?? null;
  }
  async setStatus(id: string, status: RouteRecord['status'], verifiedAt?: string): Promise<void> {
    const route = this.routes.get(id);
    if (!route) return;
    route.status = status;
    if (verifiedAt) route.verified_at = verifiedAt;
  }
  async addVerification(routeId: string, verifierToken: string): Promise<boolean> {
    const key = `${routeId}|${verifierToken}`;
    if (this.verifications.has(key)) return false;
    this.verifications.add(key);
    return true;
  }
  async verificationCount(routeId: string): Promise<number> {
    return [...this.verifications].filter((key) => key.startsWith(`${routeId}|`)).length;
  }
  async addExpiry(routeId: string, reporterToken: string): Promise<boolean> {
    const key = `${routeId}|${reporterToken}`;
    if (this.expiry.has(key)) return false;
    this.expiry.add(key);
    return true;
  }
  async expiryCount(routeId: string): Promise<number> {
    return [...this.expiry].filter((key) => key.startsWith(`${routeId}|`)).length;
  }
  async consumeRateLimit(key: string, hourBucket: string): Promise<number> {
    const fullKey = `${key}|${hourBucket}`;
    const next = (this.limits.get(fullKey) ?? 0) + 1;
    this.limits.set(fullKey, next);
    return next;
  }
}

const llm: LlmClient = {
  async tags(photo, text) {
    const source = `${text ?? ''} ${photo ? 'photo' : ''}`;
    return (source.includes('shaded') ? ['shaded'] : []) as LandscapeTag[];
  },
};

function deps(store: Store, overrides: Partial<Deps> = {}): Deps {
  return { store, llm, now: () => new Date('2026-12-08T12:00:00Z'), salt: 'test-salt', ...overrides };
}

function post(path: string, body: unknown, ip = '1.2.3.4'): Request {
  return new Request(`https://worker.test${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'cf-connecting-ip': ip },
    body: JSON.stringify(body),
  });
}

test('health endpoint does not consume the write budget', async () => {
  const store = new MemoryStore();
  const response = await handleRequest(new Request('https://worker.test/health'), deps(store));
  assert.equal(response.status, 200);
  assert.equal(store.limits.size, 0);
});

test('upload stores AI tags but never the photo', async () => {
  const store = new MemoryStore();
  const response = await handleRequest(
    post('/routes', {
      district: 'ssp',
      nodeIds: ['a', 'b'],
      hourBucket: '2026-12-08T12',
      deviceToken: 'uploader',
      photo: 'data:image/jpeg;base64,AAAA',
      text: 'shaded walkway',
    }),
    deps(store),
  );
  assert.equal(response.status, 201);
  const body = (await response.json()) as { id: string; status: string; tags: string[] };
  assert.deepEqual(body.tags, ['shaded']);
  const saved = store.routes.get(body.id)!;
  assert.equal(saved.status, 'pending');
  assert.equal(saved.pre_screen_tags, '["shaded"]');
  assert.ok(!JSON.stringify(saved).includes('AAAA'));
});

test('verification needs two distinct users and excludes the uploader', async () => {
  const store = new MemoryStore();
  const upload = await handleRequest(
    post('/routes', { district: 'ssp', nodeIds: ['a'], deviceToken: 'uploader' }),
    deps(store),
  );
  const { id } = (await upload.json()) as { id: string };

  const self = await handleRequest(post('/likes', { routeId: id, deviceToken: 'uploader' }), deps(store));
  assert.equal(self.status, 403);

  const first = await handleRequest(post('/likes', { routeId: id, deviceToken: 'user-a' }), deps(store));
  assert.deepEqual(await first.json(), { count: 1, status: 'pending', deduped: false });

  const duplicate = await handleRequest(post('/likes', { routeId: id, deviceToken: 'user-a' }), deps(store));
  assert.equal(((await duplicate.json()) as { deduped: boolean }).deduped, true);

  const second = await handleRequest(post('/likes', { routeId: id, deviceToken: 'user-b' }), deps(store));
  assert.deepEqual(await second.json(), { count: 2, status: 'verified', deduped: false });
  assert.equal(store.routes.get(id)!.status, 'verified');
});

test('three expiry reports delist a route', async () => {
  const store = new MemoryStore();
  const upload = await handleRequest(post('/routes', { district: 'ssp', nodeIds: ['a'] }), deps(store));
  const { id } = (await upload.json()) as { id: string };
  for (const token of ['r1', 'r2']) {
    await handleRequest(post('/expiry', { routeId: id, deviceToken: token }), deps(store));
  }
  assert.equal(store.routes.get(id)!.status, 'pending');
  const third = await handleRequest(post('/expiry', { routeId: id, deviceToken: 'r3' }), deps(store));
  assert.equal(((await third.json()) as { status: string }).status, 'delisted');
});

test('11th write in an hour is rejected with 429 and writes nothing', async () => {
  const store = new MemoryStore();
  for (let i = 0; i < 10; i += 1) {
    const response = await handleRequest(
      post('/routes', { district: 'ssp', nodeIds: ['a'], deviceToken: `u${i}` }),
      deps(store),
    );
    assert.equal(response.status, 201);
  }
  const before = store.routes.size;
  const rejected = await handleRequest(post('/routes', { district: 'ssp', nodeIds: ['a'] }), deps(store));
  assert.equal(rejected.status, 429);
  assert.equal(store.routes.size, before);
});

test('AI tags endpoint accepts text only', async () => {
  const store = new MemoryStore();
  const response = await handleRequest(post('/ai/tags', { text: 'shaded' }), deps(store));
  assert.deepEqual(await response.json(), { tags: ['shaded'] });
});
