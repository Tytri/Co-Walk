/**
 * HKO -> weather-latest.json.
 * Runs inside GitHub Actions so the browser never touches the CORS-less CSV.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

export const SOLAR_CSV_URL =
  'https://data.weather.gov.hk/weatherAPI/hko_data/regional-weather/latest_1min_solar_uc.csv';
export const WEATHER_API_URL =
  'https://data.weather.gov.hk/weatherAPI/opendata/weather.php?dataType=rhrread&lang=en';

export interface WeatherSnapshot {
  observedAt: string;
  generatedAt: string;
  temperatureC: number;
  relativeHumidity: number;
  directRadiationWm2: number;
  diffuseRadiationWm2: number;
  source: { radiation: string; weather: string };
}

interface HkoTemperatureRow {
  place?: string;
  value?: number;
}

interface HkoWeatherResponse {
  updateTime?: string;
  temperature?: { data?: HkoTemperatureRow[] };
  humidity?: { recordTime?: string; data?: HkoTemperatureRow[] };
}

function average(values: number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function hkTimestamp(raw: string): string {
  const match = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(raw.trim());
  if (!match) return new Date(raw).toISOString();
  const [, y, m, d, hh, mm] = match;
  return `${y}-${m}-${d}T${hh}:${mm}:00+08:00`;
}

/** Parses the UTF-8 BOM-prefixed CSV and averages all stations at the latest minute. */
export function parseSolarCsv(csv: string): { observedAt: string; direct: number; diffuse: number } {
  const lines = csv.replace(/^\uFEFF/, '').trim().split(/\r?\n/);
  if (lines.length < 2) throw new Error('solar CSV has no data rows');

  const rows = lines.slice(1).map((line) => line.split(',')).filter((cells) => cells.length >= 5);
  if (rows.length === 0) throw new Error('solar CSV has no valid rows');

  const latest = rows.reduce((max, cells) => (cells[0]! > max ? cells[0]! : max), rows[0]![0]!);
  const selected = rows.filter((cells) => cells[0] === latest);
  const direct = average(selected.map((cells) => Number(cells[3]) || 0));
  const diffuse = average(selected.map((cells) => Number(cells[4]) || 0));
  return { observedAt: hkTimestamp(latest), direct, diffuse };
}

function stationValue(rows: HkoTemperatureRow[] | undefined, preferred: string): number {
  if (!rows || rows.length === 0) return 0;
  const target = rows.find((row) => row.place === preferred);
  return target?.value ?? average(rows.map((row) => Number(row.value) || 0));
}

export function parseWeatherJson(json: HkoWeatherResponse): {
  temperatureC: number;
  relativeHumidity: number;
  observedAt: string;
} {
  const temperatureC = stationValue(json.temperature?.data, 'Hong Kong Observatory');
  const relativeHumidity = stationValue(json.humidity?.data, 'Hong Kong Observatory');
  const observedAt = json.humidity?.recordTime ?? json.updateTime ?? new Date().toISOString();
  return { temperatureC, relativeHumidity, observedAt };
}

export function buildSnapshot(
  csv: string,
  weather: HkoWeatherResponse,
  generatedAt = new Date().toISOString(),
): WeatherSnapshot {
  const solar = parseSolarCsv(csv);
  const conditions = parseWeatherJson(weather);
  return {
    observedAt: solar.observedAt,
    generatedAt,
    temperatureC: conditions.temperatureC,
    relativeHumidity: conditions.relativeHumidity,
    directRadiationWm2: Number(solar.direct.toFixed(2)),
    diffuseRadiationWm2: Number(solar.diffuse.toFixed(2)),
    source: { radiation: SOLAR_CSV_URL, weather: WEATHER_API_URL },
  };
}

async function fetchText(url: string, fetcher: typeof fetch): Promise<string> {
  const response = await fetcher(url);
  if (!response.ok) throw new Error(`fetch failed: ${response.status} ${url}`);
  return response.text();
}

export async function refreshWeather(
  outputPath: string,
  fetcher: typeof fetch = fetch,
  now = new Date(),
): Promise<{ updated: boolean; snapshot?: WeatherSnapshot; reason?: string }> {
  try {
    const [csv, weatherText] = await Promise.all([
      fetchText(SOLAR_CSV_URL, fetcher),
      fetchText(WEATHER_API_URL, fetcher),
    ]);
    const snapshot = buildSnapshot(csv, JSON.parse(weatherText) as HkoWeatherResponse, now.toISOString());
    await mkdir(dirname(outputPath), { recursive: true });
    await writeFile(outputPath, `${JSON.stringify(snapshot, null, 2)}\n`, 'utf8');
    return { updated: true, snapshot };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    const existing = await readFile(outputPath, 'utf8').catch(() => null);
    if (existing) return { updated: false, reason: `${reason}; kept previous snapshot` };
    throw error;
  }
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop() ?? '')) {
  const output = resolve(process.argv[2] ?? 'public/weather-latest.json');
  const result = await refreshWeather(output);
  if (result.updated) {
    console.log(`weather snapshot written to ${output} (${result.snapshot?.observedAt})`);
  } else {
    console.warn(`weather snapshot not updated: ${result.reason}`);
  }
}
