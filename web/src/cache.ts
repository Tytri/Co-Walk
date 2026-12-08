/** IndexedDB caches for offline regions, weather and versioned community files. */
import { openDB, type IDBPDatabase } from 'idb';
import type { RegionFile } from '../../scripts/src/schema.ts';
import type { WeatherSnapshot } from '../../scripts/src/weather.ts';

interface Stored<T> {
  key: string;
  value: T;
  fetchedAt: string;
}

const DATABASE = 'cowalk';
const VERSION = 1;

function connect(): Promise<IDBPDatabase> {
  return openDB(DATABASE, VERSION, {
    upgrade(database) {
      for (const store of ['regions', 'weather', 'community']) {
        if (!database.objectStoreNames.contains(store)) database.createObjectStore(store, { keyPath: 'key' });
      }
    },
  });
}

async function read<T>(store: string, key: string): Promise<T | null> {
  const database = await connect();
  const item = (await database.get(store, key)) as Stored<T> | undefined;
  return item?.value ?? null;
}

async function write<T>(store: string, key: string, value: T): Promise<void> {
  const database = await connect();
  await database.put(store, { key, value, fetchedAt: new Date().toISOString() } satisfies Stored<T>);
}

export const getRegion = (district: string): Promise<RegionFile | null> => read<RegionFile>('regions', district);
export const putRegion = (district: string, file: RegionFile): Promise<void> => write('regions', district, file);
export const getWeather = (): Promise<WeatherSnapshot | null> => read<WeatherSnapshot>('weather', 'latest');
export const putWeather = (snapshot: WeatherSnapshot): Promise<void> => write('weather', 'latest', snapshot);
export const getCommunity = <T>(district: string): Promise<T | null> => read<T>('community', district);
export const putCommunity = <T>(district: string, value: T): Promise<void> => write('community', district, value);

/** A district is only re-downloaded when the manifest version is newer. */
export function shouldDownload(localVersion: number | undefined, manifestVersion: number): boolean {
  return localVersion === undefined || manifestVersion > localVersion;
}
