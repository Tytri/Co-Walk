/** Minimal D1 surface used by Co-Walk, behind an injectable Store for tests. */

export interface D1Prepared {
  bind(...values: unknown[]): D1Prepared;
  all<T>(): Promise<{ results: T[] }>;
  first<T>(): Promise<T | null>;
  run(): Promise<{ success: boolean; meta?: { changes?: number } }>;
}

export interface D1Database {
  prepare(query: string): D1Prepared;
}

export interface RouteRecord {
  id: string;
  district: string;
  node_ids: string;
  hour_bucket: string;
  pre_screen_tags: string;
  status: 'pending' | 'verified' | 'delisted';
  uploader_token: string;
  created_at: string;
  verified_at?: string | null;
}

export interface Store {
  insertRoute(route: RouteRecord): Promise<void>;
  getRoute(id: string): Promise<RouteRecord | null>;
  setStatus(id: string, status: RouteRecord['status'], verifiedAt?: string): Promise<void>;
  addVerification(routeId: string, verifierToken: string): Promise<boolean>;
  verificationCount(routeId: string): Promise<number>;
  addExpiry(routeId: string, reporterToken: string): Promise<boolean>;
  expiryCount(routeId: string): Promise<number>;
  consumeRateLimit(key: string, hourBucket: string): Promise<number>;
}

export function d1Store(db: D1Database): Store {
  return {
    async insertRoute(route) {
      await db
        .prepare(
          `INSERT INTO routes (id, district, node_ids, hour_bucket, pre_screen_tags, status, uploader_token, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          route.id,
          route.district,
          route.node_ids,
          route.hour_bucket,
          route.pre_screen_tags,
          route.status,
          route.uploader_token,
          route.created_at,
        )
        .run();
    },
    async getRoute(id) {
      return db.prepare('SELECT * FROM routes WHERE id = ?').bind(id).first<RouteRecord>();
    },
    async setStatus(id, status, verifiedAt) {
      await db
        .prepare('UPDATE routes SET status = ?, verified_at = COALESCE(?, verified_at) WHERE id = ?')
        .bind(status, verifiedAt ?? null, id)
        .run();
    },
    async addVerification(routeId, verifierToken) {
      const result = await db
        .prepare('INSERT OR IGNORE INTO verifications (route_id, verifier_token, created_at) VALUES (?, ?, ?)')
        .bind(routeId, verifierToken, new Date().toISOString())
        .run();
      return (result.meta?.changes ?? 0) > 0;
    },
    async verificationCount(routeId) {
      const row = await db
        .prepare('SELECT COUNT(*) AS count FROM verifications WHERE route_id = ?')
        .bind(routeId)
        .first<{ count: number }>();
      return Number(row?.count ?? 0);
    },
    async addExpiry(routeId, reporterToken) {
      const result = await db
        .prepare('INSERT OR IGNORE INTO expiry_reports (route_id, reporter_token, created_at) VALUES (?, ?, ?)')
        .bind(routeId, reporterToken, new Date().toISOString())
        .run();
      return (result.meta?.changes ?? 0) > 0;
    },
    async expiryCount(routeId) {
      const row = await db
        .prepare('SELECT COUNT(*) AS count FROM expiry_reports WHERE route_id = ?')
        .bind(routeId)
        .first<{ count: number }>();
      return Number(row?.count ?? 0);
    },
    async consumeRateLimit(key, hourBucket) {
      const row = await db
        .prepare('SELECT count FROM rate_limits WHERE key = ? AND hour_bucket = ?')
        .bind(key, hourBucket)
        .first<{ count: number }>();
      const next = Number(row?.count ?? 0) + 1;
      await db
        .prepare(
          `INSERT INTO rate_limits (key, hour_bucket, count) VALUES (?, ?, ?)
           ON CONFLICT(key, hour_bucket) DO UPDATE SET count = excluded.count`,
        )
        .bind(key, hourBucket, next)
        .run();
      return next;
    },
  };
}
