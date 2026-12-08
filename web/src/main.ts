import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import './style.css';
import { decodeEdges, type RegionFile } from '../../scripts/src/schema.ts';
import type { WeatherSnapshot } from '../../scripts/src/weather.ts';
import type { CommunityFile } from '../../scripts/src/export-community.ts';
import { getCommunity, getRegion, getWeather, putCommunity, putRegion, putWeather, shouldDownload } from './cache.ts';
import { buildUploadPayload, type LocalPoint } from './privacy.ts';
import { buildGraphFromDecoded, findCoolRoute, type Graph, type RouteResult } from './router.ts';

interface Prefs {
  largeText: boolean;
  stepFree: boolean;
  heatSensitive: boolean;
  speed: number;
}

const API_BASE = (import.meta.env.VITE_WORKER_URL ?? '').replace(/\/$/, '');
const ORIGIN = { lat: 22.3305, lng: 114.1545 };
const DISTRICT = 'ssp';

function loadPrefs(): Prefs {
  try {
    const raw = localStorage.getItem('cowalk.prefs');
    if (raw) return { largeText: false, stepFree: false, heatSensitive: false, speed: 4, ...JSON.parse(raw) };
  } catch {
    // ignore malformed local preferences
  }
  return { largeText: false, stepFree: false, heatSensitive: false, speed: 4 };
}

const prefs = loadPrefs();
function savePrefs(): void {
  localStorage.setItem('cowalk.prefs', JSON.stringify(prefs));
}

function deviceToken(): string {
  let token = localStorage.getItem('cowalk.deviceToken');
  if (!token) {
    token = crypto.randomUUID();
    localStorage.setItem('cowalk.deviceToken', token);
  }
  return token;
}

function el<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`missing element #${id}`);
  return node as T;
}

function toLocal(lat: number, lng: number): LocalPoint {
  return {
    x: (lng - ORIGIN.lng) * 111320 * Math.cos((ORIGIN.lat * Math.PI) / 180),
    y: (lat - ORIGIN.lat) * 111320,
  };
}

function toLatLng(point: { x: number; y: number }): [number, number] {
  return [
    ORIGIN.lat + point.y / 111320,
    ORIGIN.lng + point.x / (111320 * Math.cos((ORIGIN.lat * Math.PI) / 180)),
  ];
}

const map = L.map('map').setView([ORIGIN.lat, ORIGIN.lng], 15);
L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
  attribution: '&copy; OpenStreetMap contributors | Map from Lands Department / 地政總署',
  maxZoom: 19,
}).addTo(map);

let graph: Graph | null = null;
let weather: WeatherSnapshot | null = null;
let route: RouteResult | null = null;
let startPoint: LocalPoint | null = null;
let endPoint: LocalPoint | null = null;
let community: CommunityFile[] = [];
let layer: L.Polyline | null = null;
let pendingStartMarker: L.Marker | null = null;
let pendingEndMarker: L.Marker | null = null;

function nearestNodeId(point: LocalPoint): string | null {
  if (!graph) return null;
  let best = Infinity;
  let id: string | null = null;
  for (const node of graph.nodes) {
    const distance = Math.hypot(node.x - point.x, node.y - point.y);
    if (distance < best) {
      best = distance;
      id = node.id;
    }
  }
  return id;
}

function showHeat(risk: string, mrt: number): void {
  const meter = el<HTMLDivElement>('heat-meter');
  meter.className = `heat-${risk}`;
  el<HTMLSpanElement>('heat-label').textContent =
    mrt > 0 ? `熱壓力計：MRT ${mrt}°C（估計值）` : '熱壓力計：尚無路線';
  el<HTMLDivElement>('heat-fill').style.width = `${Math.min(100, Math.max(0, (mrt / 60) * 100))}%`;
}

function showWeather(): void {
  if (!weather) return;
  const hour = new Date(Date.now() + 8 * 60 * 60 * 1000).getUTCHours();
  const night = hour < 7 || hour >= 19 ? '（夜間不更新）' : '';
  el<HTMLElement>('weather-line').textContent =
    `氣溫 ${weather.temperatureC}°C｜直射 ${weather.directRadiationWm2} W/m²｜資料時間 ${weather.observedAt} ${night}`;
}

async function loadWeather(): Promise<void> {
  try {
    const response = await fetch('../weather-latest.json', { cache: 'no-store' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    weather = (await response.json()) as WeatherSnapshot;
    await putWeather(weather);
  } catch {
    weather = await getWeather();
    el<HTMLElement>('offline-note').textContent = '離線模式：使用本機天氣快取';
  }
  showWeather();
}

async function loadRegions(): Promise<void> {
  let files: RegionFile[] = [];
  try {
    const manifest = (await (await fetch('../regions/manifest.json')).json()) as {
      districts: Record<string, { files: string[] }>;
    };
    const names = manifest.districts[DISTRICT]?.files ?? [`${DISTRICT}.json`];
    for (const name of names) {
      const file = (await (await fetch(`../regions/${name}`)).json()) as RegionFile;
      await putRegion(DISTRICT, file);
      files.push(file);
    }
  } catch {
    const cached = await getRegion(DISTRICT);
    if (cached) files = [cached];
  }
  if (files.length === 0) return;
  graph = buildGraphFromDecoded(files.map((file) => ({
    nodes: file.nodes,
    links: file.links,
    edges: decodeEdges(file.edgesBase64),
  })));
  el<HTMLButtonElement>('plan').disabled = false;
}

async function loadCommunity(): Promise<void> {
  try {
    const manifest = (await (await fetch('../community-manifest.json')).json()) as {
      districts: Record<string, { version: number; file: string }>;
    };
    for (const [district, entry] of Object.entries(manifest.districts)) {
      const cached = await getCommunity<CommunityFile>(district);
      if (!shouldDownload(cached?.version, entry.version) && cached) {
        community.push(cached);
        continue;
      }
      const file = (await (await fetch(`../${entry.file}`)).json()) as CommunityFile;
      await putCommunity(district, file);
      community.push(file);
    }
  } catch {
    const cached = await getCommunity<CommunityFile>(DISTRICT);
    if (cached) community = [cached];
  }
  renderCommunity(community);
}

function renderCommunity(items: CommunityFile[]): void {
  const list = el<HTMLUListElement>('community');
  list.replaceChildren();
  for (const file of items) {
    for (const item of file.routes) {
      const li = document.createElement('li');
      li.textContent = `${item.id}｜熱度 ${item.heat}｜${item.tags.join(', ') || '無標籤'}`;
      const verify = document.createElement('button');
      verify.type = 'button';
      verify.textContent = '讚好/驗證';
      verify.addEventListener('click', () => void write('/likes', { routeId: item.id }));
      const report = document.createElement('button');
      report.type = 'button';
      report.textContent = '失效回報';
      report.addEventListener('click', () => void write('/expiry', { routeId: item.id }));
      li.append(' ', verify, ' ', report);
      list.append(li);
    }
  }
}

async function write(path: string, body: Record<string, unknown>): Promise<void> {
  try {
    const response = await fetch(`${API_BASE}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...body, deviceToken: deviceToken() }),
    });
    const text = response.status === 429 ? '已達每小時上限，請稍後再試' : JSON.stringify(await response.json());
    el<HTMLElement>('ai-result').textContent = text;
  } catch {
    el<HTMLElement>('ai-result').textContent = '無法連線到寫入服務';
  }
}

async function compressPhoto(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 512 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.7);
}

function applyPrefs(): void {
  document.documentElement.classList.toggle('large-text', prefs.largeText);
  el<HTMLButtonElement>('font-toggle').textContent = `長者大字體：${prefs.largeText ? '開' : '關'}`;
  el<HTMLInputElement>('pref-stepfree').checked = prefs.stepFree;
  el<HTMLInputElement>('pref-heat').checked = prefs.heatSensitive;
  el<HTMLInputElement>('pref-speed').value = String(prefs.speed);
  el<HTMLElement>('speed-label').textContent = String(prefs.speed);
}

function bindUi(): void {
  applyPrefs();
  el<HTMLButtonElement>('font-toggle').addEventListener('click', () => {
    prefs.largeText = !prefs.largeText;
    savePrefs();
    applyPrefs();
  });
  el<HTMLButtonElement>('settings-toggle').addEventListener('click', () => {
    const panel = el<HTMLElement>('settings');
    panel.hidden = !panel.hidden;
  });
  for (const id of ['pref-stepfree', 'pref-heat'] as const) {
    el<HTMLInputElement>(id).addEventListener('change', (event) => {
      const checked = (event.target as HTMLInputElement).checked;
      if (id === 'pref-stepfree') prefs.stepFree = checked;
      else prefs.heatSensitive = checked;
      savePrefs();
    });
  }
  el<HTMLInputElement>('pref-speed').addEventListener('change', (event) => {
    prefs.speed = Number((event.target as HTMLInputElement).value);
    el<HTMLElement>('speed-label').textContent = String(prefs.speed);
    savePrefs();
  });

  map.on('click', (event) => {
    const point = toLocal(event.latlng.lat, event.latlng.lng);
    if (!startPoint) {
      startPoint = point;
      pendingStartMarker?.remove();
      pendingStartMarker = L.marker(event.latlng).addTo(map).bindPopup('起點');
    } else if (!endPoint) {
      endPoint = point;
      pendingEndMarker?.remove();
      pendingEndMarker = L.marker(event.latlng).addTo(map).bindPopup('終點');
    }
    el<HTMLElement>('route-info').textContent = `起點 ${nearestNodeId(startPoint) ?? '?'} → 終點 ${nearestNodeId(endPoint ?? point) ?? '?'}`;
  });

  el<HTMLButtonElement>('plan').addEventListener('click', () => {
    if (!graph || !weather || !startPoint || !endPoint) {
      el<HTMLElement>('route-info').textContent = '請先載入資料並在地圖點選起點與終點。';
      return;
    }
    const startId = nearestNodeId(startPoint);
    const endId = nearestNodeId(endPoint);
    if (!startId || !endId) return;
    route = findCoolRoute(graph, {
      startId,
      endId,
      date: new Date(),
      weather,
      lat: ORIGIN.lat,
      lng: ORIGIN.lng,
      stepFree: prefs.stepFree,
    });
    if (!route) {
      el<HTMLElement>('route-info').textContent = '找不到符合條件的路線。';
      return;
    }
    layer?.remove();
    layer = L.polyline(route.coords.map(toLatLng), { color: '#0f766e', weight: 6 }).addTo(map);
    el<HTMLElement>('route-info').textContent = `${route.distance} m｜${route.nodeIds.length} 個節點｜最高 MRT ${route.maxMrt}°C（估計值）`;
    showHeat(route.risk, route.maxMrt);
    el<HTMLButtonElement>('share').disabled = false;
  });

  el<HTMLButtonElement>('share').addEventListener('click', () => {
    if (!route || !graph) return;
    const payload = buildUploadPayload({
      track: route.coords,
      nodes: graph.nodes,
      district: DISTRICT,
      date: new Date(),
      deviceToken: deviceToken(),
    });
    if (!payload) {
      el<HTMLElement>('ai-result').textContent = '路線過短，無法分享。';
      return;
    }
    void write('/routes', payload as unknown as Record<string, unknown>);
  });

  el<HTMLButtonElement>('ai-search').addEventListener('click', () => {
    const text = el<HTMLInputElement>('ai-text').value;
    const file = el<HTMLInputElement>('ai-photo').files?.[0];
    void (async () => {
      const photo = file ? await compressPhoto(file) : undefined;
      if (!text && !photo) return;
      try {
        const response = await fetch(`${API_BASE}/ai/tags`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ text, photo, deviceToken: deviceToken() }),
        });
        const tags = ((await response.json()) as { tags: string[] }).tags;
        const matched = community.flatMap((item) => item.routes).filter((item) => tags.some((tag) => item.tags.includes(tag)));
        el<HTMLElement>('ai-result').textContent = `標籤 ${tags.join(', ') || '無'}｜符合 ${matched.length} 條路線`;
        renderCommunity([{ version: 0, district: 'filtered', generatedAt: '', routes: matched }]);
      } catch {
        el<HTMLElement>('ai-result').textContent = 'AI 標籤服務無法連線';
      }
    })();
  });
}

applyPrefs();
bindUi();
void Promise.all([loadWeather(), loadRegions(), loadCommunity()]);
