/**
 * Co-Walk write-only Worker: upload, verification, expiry and AI tags.
 * Reads never pass through this Worker.
 */
import { openAiClient, type AiEnv, type LlmClient } from './ai.js';
import { d1Store, type D1Database, type Store } from './store.js';

export const RATE_LIMIT_PER_HOUR = 10;
export const VERIFY_THRESHOLD = 2;
export const DELIST_THRESHOLD = 3;

export interface WorkerEnv extends AiEnv {
  DB: D1Database;
  DEDUP_SALT?: string;
}

export interface Deps {
  store: Store;
  llm: LlmClient;
  now?: () => Date;
  salt?: string;
  rateLimit?: number;
}

interface Body {
  [key: string]: unknown;
}

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status });
}

async function pseudonym(token: string, salt: string): Promise<string> {
  const bytes = new TextEncoder().encode(`${salt}:${token}`);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (value) => value.toString(16).padStart(2, '0')).join('');
}

function photoBase64(value: unknown): string | undefined {
  if (typeof value !== 'string' || !value.startsWith('data:image')) return undefined;
  const comma = value.indexOf(',');
  return comma >= 0 ? value.slice(comma + 1).slice(0, 1_500_000) : undefined;
}

async function parseBody(request: Request): Promise<Body | null> {
  try {
    const parsed: unknown = await request.json();
    return parsed && typeof parsed === 'object' ? (parsed as Body) : null;
  } catch {
    return null;
  }
}

export async function handleRequest(request: Request, deps: Deps): Promise<Response> {
  const url = new URL(request.url);
  const now = deps.now ?? (() => new Date());
  const salt = deps.salt ?? 'cowalk-dedup-v1';
  const limit = deps.rateLimit ?? RATE_LIMIT_PER_HOUR;

  if (url.pathname === '/health' && request.method === 'GET') {
    return json({ ok: true, service: 'cowalk-worker' });
  }

  if (request.method !== 'POST') return json({ error: 'method not allowed' }, 405);
  const body = await parseBody(request);
  if (!body) return json({ error: 'invalid JSON body' }, 400);

  const routeId = String(body.routeId ?? '').slice(0, 200);
  const deviceToken = String(body.deviceToken ?? '').slice(0, 500);
  const rateKey =
    request.headers.get('cf-connecting-ip') ??
    request.headers.get('x-forwarded-for') ??
    `device:${deviceToken}`;
  const hourBucket = now().toISOString().slice(0, 13);
  const used = await deps.store.consumeRateLimit(`${rateKey}`, hourBucket);
  if (used > limit) return json({ error: 'rate limit exceeded' }, 429);

  if (url.pathname === '/ai/tags') {
    const tags = await deps.llm.tags(photoBase64(body.photo), typeof body.text === 'string' ? body.text.slice(0, 500) : undefined);
    return json({ tags });
  }

  if (url.pathname === '/routes') {
    const district = String(body.district ?? '').slice(0, 100);
    const nodeIds = Array.isArray(body.nodeIds) ? body.nodeIds.map(String) : [];
    if (!district || nodeIds.length === 0 || nodeIds.length > 5000) {
      return json({ error: 'district and non-empty nodeIds are required' }, 400);
    }
    const hour = String(body.hourBucket ?? '').slice(0, 13) || hourBucket;
    const photo = photoBase64(body.photo);
    const text = typeof body.text === 'string' ? body.text.slice(0, 500) : undefined;
    const tags = await deps.llm.tags(photo, text);
    const uploader = await pseudonym(deviceToken, salt);
    const id = crypto.randomUUID();
    await deps.store.insertRoute({
      id,
      district,
      node_ids: JSON.stringify(nodeIds.slice(0, 5000)),
      hour_bucket: hour,
      pre_screen_tags: JSON.stringify(tags),
      status: 'pending',
      uploader_token: uploader,
      created_at: now().toISOString(),
      verified_at: null,
    });
    return json({ id, status: 'pending', tags }, 201);
  }

  if (url.pathname === '/likes' || url.pathname === '/expiry') {
    if (!routeId) return json({ error: 'routeId is required' }, 400);
    const route = await deps.store.getRoute(routeId);
    if (!route) return json({ error: 'route not found' }, 404);
    const token = await pseudonym(deviceToken, salt);

    if (url.pathname === '/likes') {
      if (route.uploader_token === token) return json({ error: 'uploader cannot verify own route' }, 403);
      const added = await deps.store.addVerification(routeId, token);
      let count = await deps.store.verificationCount(routeId);
      let status = route.status;
      if (added && count >= VERIFY_THRESHOLD && status === 'pending') {
        status = 'verified';
        await deps.store.setStatus(routeId, 'verified', now().toISOString());
      }
      return json({ count, status, deduped: !added });
    }

    const added = await deps.store.addExpiry(routeId, token);
    const count = await deps.store.expiryCount(routeId);
    let status = route.status;
    if (added && count >= DELIST_THRESHOLD && status !== 'delisted') {
      status = 'delisted';
      await deps.store.setStatus(routeId, status);
    }
    return json({ count, status, deduped: !added });
  }

  return json({ error: 'not found' }, 404);
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    return handleRequest(request, {
      store: d1Store(env.DB),
      llm: openAiClient(env),
      salt: env.DEDUP_SALT,
    });
  },
};
