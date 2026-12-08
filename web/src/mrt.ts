/** Simplified Höppe MRT with four-slot shade interpolation and 45/50°C warnings. */
import { FLAG, type Edge } from '../../scripts/src/schema.ts';
import { solarPosition } from '../../scripts/src/terrain.ts';

export type Risk = 'normal' | 'yellow' | 'red';

export interface WeatherInput {
  temperatureC: number;
  directRadiationWm2: number;
  diffuseRadiationWm2: number;
}

export interface MrtResult {
  mrt: number;
  risk: Risk;
  label: string;
  shade: number;
}

const SIGMA = 5.670374419e-8;
const SLOT_HOURS = [8, 11, 14, 17];

function hktHour(date: Date): number {
  const shifted = new Date(date.getTime() + 8 * 60 * 60 * 1000);
  return shifted.getUTCHours() + shifted.getUTCMinutes() / 60;
}

/** side 0 = left of the stored edge direction, side 1 = right. */
export function interpolateShade(
  edge: Edge,
  date: Date,
  lat: number,
  lng: number,
  side: 0 | 1,
): number {
  const sun = solarPosition(date, lat, lng);
  if (sun.altitudeDeg <= 0) return 0;

  const hour = hktHour(date);
  let lower = 0;
  while (lower < SLOT_HOURS.length - 2 && hour > SLOT_HOURS[lower + 1]!) lower += 1;
  const fromHour = SLOT_HOURS[lower]!;
  const toHour = SLOT_HOURS[lower + 1]!;
  const rawWeight = (hour - fromHour) / (toHour - fromHour);
  const weight = Math.max(0, Math.min(1, rawWeight));
  const from = edge.shade[lower]?.[side] ?? 0;
  const to = edge.shade[lower + 1]?.[side] ?? from;
  return from + (to - from) * weight;
}

export function computeMrt(options: {
  edge: Edge;
  weather: WeatherInput;
  date: Date;
  lat: number;
  lng: number;
  side: 0 | 1;
}): MrtResult {
  const { edge, weather, date, lat, lng, side } = options;
  const sun = solarPosition(date, lat, lng);
  const shade = interpolateShade(edge, date, lat, lng, side);
  const solarFactor = Math.max(0, Math.sin((sun.altitudeDeg * Math.PI) / 180));
  const direct = weather.directRadiationWm2 * (1 - shade) * solarFactor;
  const diffuse = weather.diffuseRadiationWm2 * edge.svf;
  const irradiance = direct + diffuse;

  let surfaceOffset = 4;
  if (edge.flags & FLAG.AIR_CONDITIONED) surfaceOffset = -5;
  else if (edge.flags & FLAG.COVERED) surfaceOffset = -2;
  const surfaceK = weather.temperatureC + surfaceOffset + 273.15;
  // An open-sky effective temperature keeps night-time MRT physically sensible.
  const skyK = weather.temperatureC - 20 + 273.15;

  const mrt =
    Math.pow(
      (irradiance + edge.svf * SIGMA * Math.pow(skyK, 4) + (1 - edge.svf) * SIGMA * Math.pow(surfaceK, 4)) /
        SIGMA,
      0.25,
    ) -
    273.15;

  const risk: Risk = mrt > 50 ? 'red' : mrt > 45 ? 'yellow' : 'normal';
  const label =
    risk === 'red' ? '紅色高危：優先室內空調路線' : risk === 'yellow' ? '黃色警告：建議繞道' : '正常';
  return { mrt: Number(mrt.toFixed(1)), risk, label, shade };
}
