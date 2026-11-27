import { Logger } from '@nestjs/common';
import { fetchJson } from '../http.js';
import type {
  ExternalNetwork,
  ExternalStation,
  FuelSourceAdapter,
  FuelSourceSnapshot,
} from '../interfaces/fuel-source.adapter.js';

/*
 * OpenStreetMap via the Overpass API: locations of every fuel station in Ukraine, of any network.
 * No prices. Data © OpenStreetMap contributors, ODbL — the frontend must show the attribution.
 *
 * Public Overpass servers are often overloaded, so the mirrors are tried in turn.
 */
const OVERPASS_MIRRORS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

const UA_AREA = 'area["ISO3166-1"="UA"][admin_level=2]->.ua;';
const FUEL_QUERY = `[out:json][timeout:240];${UA_AREA}nwr["amenity"="fuel"](area.ua);out center tags;`;
const PLACES_QUERY = `[out:json][timeout:120];${UA_AREA}node["place"~"^(city|town)$"](area.ua);out;`;

/** A station further than this from any city/town keeps the city from its own tags, if any. */
const MAX_CITY_DISTANCE_KM = 20;
/** Brands with fewer stations than this go to the "other" network instead of getting their own. */
const MIN_STATIONS_PER_NETWORK = 3;

export const OTHER_NETWORK: ExternalNetwork = { name: 'Інші АЗС', slug: 'other' };

export interface OsmElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

/** Canonical networks and the brand/name spellings seen in OSM for them. */
const KNOWN_NETWORKS: (ExternalNetwork & { aliases: string[] })[] = [
  { slug: 'wog', name: 'WOG', aliases: ['wog', 'вог'] },
  { slug: 'okko', name: 'OKKO', aliases: ['okko', 'окко'] },
  { slug: 'upg', name: 'UPG', aliases: ['upg'] },
  { slug: 'socar', name: 'SOCAR', aliases: ['socar', 'сокар'] },
  { slug: 'klo', name: 'KLO', aliases: ['klo', 'кло'] },
  { slug: 'brsm', name: 'БРСМ-Нафта', aliases: ['брсм-нафта', 'брсм', 'brsm', 'brsm-nafta'] },
  { slug: 'ukrnafta', name: 'Укрнафта', aliases: ['ukrnafta', 'укрнафта'] },
  { slug: 'avias', name: 'Авіас', aliases: ['авіас', 'авіас плюс', 'avias'] },
  { slug: 'anp', name: 'ANP', aliases: ['anp'] },
  { slug: 'amic', name: 'Amic', aliases: ['amic', 'amic energy'] },
  { slug: 'shell', name: 'Shell', aliases: ['shell'] },
  { slug: 'ukr-petrol', name: 'Укр-Петроль', aliases: ['укр-петроль', 'ukr-petrol'] },
  { slug: 'motto', name: 'Motto', aliases: ['motto'] },
  { slug: 'bvs', name: 'BVS', aliases: ['bvs'] },
  { slug: 'marshal', name: 'Marshal', aliases: ['marshal'] },
  { slug: 'avantage-7', name: 'Avantage 7', aliases: ['avantage 7', 'avantage7'] },
  { slug: 'chipo', name: 'CHIPO', aliases: ['chipo'] },
  { slug: 'atan', name: 'Атан', aliases: ['атан', 'atan'] },
  { slug: 'tes', name: 'TES', aliases: ['tes', 'тес', 'тэс'] },
  { slug: 'sun-oil', name: 'Sun Oil', aliases: ['sun oil'] },
  { slug: 'parallel', name: 'Паралель', aliases: ['паралель', 'parallel'] },
  { slug: 'vt-petroleum', name: 'VT Petroleum', aliases: ['vt petroleum'] },
];

const ALIASES = new Map(KNOWN_NETWORKS.flatMap((n) => n.aliases.map((a) => [a, n] as const)));

/** Generic names that say nothing about the brand. */
const GENERIC_NAME_RE = /^(азс|агзс|азк|агнкс.*|газ|пропан|метан|заправка|fuel|gas station)$/i;

const TRANSLIT: Record<string, string> = {
  а: 'a',
  б: 'b',
  в: 'v',
  г: 'h',
  ґ: 'g',
  д: 'd',
  е: 'e',
  є: 'ie',
  ж: 'zh',
  з: 'z',
  и: 'y',
  і: 'i',
  ї: 'i',
  й: 'i',
  к: 'k',
  л: 'l',
  м: 'm',
  н: 'n',
  о: 'o',
  п: 'p',
  р: 'r',
  с: 's',
  т: 't',
  у: 'u',
  ф: 'f',
  х: 'kh',
  ц: 'ts',
  ч: 'ch',
  ш: 'sh',
  щ: 'shch',
  ь: '',
  ю: 'iu',
  я: 'ia',
  ы: 'y',
  э: 'e',
  ё: 'io',
  ъ: '',
};

export function slugify(value: string): string {
  return value
    .toLowerCase()
    .split('')
    .map((ch) => TRANSLIT[ch] ?? ch)
    .join('')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** The station's network from its brand (or name when there is no brand); null when unbranded. */
export function resolveOsmNetwork(tags: Record<string, string> = {}): ExternalNetwork | null {
  const clean = (v?: string) => v?.replace(/\s+/g, ' ').trim();
  const brand = clean(tags.brand);
  const name = clean(tags.name);

  for (const value of [brand, name]) {
    if (!value || GENERIC_NAME_RE.test(value)) continue;
    const known = ALIASES.get(value.toLowerCase());
    if (known) return { name: known.name, slug: known.slug };
  }

  // Only an explicit brand tag creates a new network; free-form names are too noisy.
  if (brand && !GENERIC_NAME_RE.test(brand)) {
    const slug = slugify(brand);
    if (slug) return { name: brand, slug };
  }
  return null;
}

/** First two digits of a KATOTTH code ("UA80000000000093317") → region. */
const KATOTTH_REGIONS: Record<string, string> = {
  '01': 'Автономна Республіка Крим',
  '05': 'Вінницька область',
  '07': 'Волинська область',
  '12': 'Дніпропетровська область',
  '14': 'Донецька область',
  '18': 'Житомирська область',
  '21': 'Закарпатська область',
  '23': 'Запорізька область',
  '26': 'Івано-Франківська область',
  '32': 'Київська область',
  '35': 'Кіровоградська область',
  '44': 'Луганська область',
  '46': 'Львівська область',
  '48': 'Миколаївська область',
  '51': 'Одеська область',
  '53': 'Полтавська область',
  '56': 'Рівненська область',
  '59': 'Сумська область',
  '61': 'Тернопільська область',
  '63': 'Харківська область',
  '65': 'Херсонська область',
  '68': 'Хмельницька область',
  '71': 'Черкаська область',
  '73': 'Чернівецька область',
  '74': 'Чернігівська область',
  '80': 'Київ',
  '85': 'Севастополь',
};

export interface OsmPlace {
  name: string;
  region?: string;
  lat: number;
  lon: number;
}

export function toOsmPlace(el: OsmElement): OsmPlace | null {
  const name = el.tags?.['name:uk'] ?? el.tags?.name;
  if (!name || el.lat === undefined || el.lon === undefined) return null;
  const code = el.tags?.katotth?.match(/^UA(\d{2})/)?.[1];
  return { name, region: code ? KATOTTH_REGIONS[code] : undefined, lat: el.lat, lon: el.lon };
}

/** Equirectangular distance; accurate enough at city scale. */
function distanceKm(lat1: number, lon1: number, lat2: number, lon2: number) {
  const x = (((lon2 - lon1) * Math.PI) / 180) * Math.cos((((lat1 + lat2) / 2) * Math.PI) / 180);
  const y = ((lat2 - lat1) * Math.PI) / 180;
  return Math.sqrt(x * x + y * y) * 6371;
}

export function nearestPlace(lat: number, lon: number, places: OsmPlace[]) {
  let best: OsmPlace | undefined;
  let bestKm = Infinity;
  for (const place of places) {
    const km = distanceKm(lat, lon, place.lat, place.lon);
    if (km < bestKm) {
      best = place;
      bestKm = km;
    }
  }
  return best ? { place: best, km: bestKm } : undefined;
}

/**
 * Converts Overpass elements into stations. Stations of `excludedSlugs` networks are dropped:
 * those come with prices from their own adapters, and importing them twice would duplicate them.
 */
export function buildOsmStations(
  fuelElements: OsmElement[],
  places: OsmPlace[],
  excludedSlugs: ReadonlySet<string>,
): ExternalStation[] {
  const candidates = fuelElements.flatMap((el) => {
    const lat = el.lat ?? el.center?.lat;
    const lon = el.lon ?? el.center?.lon;
    if (lat === undefined || lon === undefined) return [];
    const tags = el.tags ?? {};
    return [{ el, tags, lat, lon, network: resolveOsmNetwork(tags) }];
  });

  const perSlug = new Map<string, number>();
  for (const c of candidates) {
    if (c.network) perSlug.set(c.network.slug, (perSlug.get(c.network.slug) ?? 0) + 1);
  }

  const stations: ExternalStation[] = [];
  for (const { el, tags, lat, lon, network: resolved } of candidates) {
    if (resolved && excludedSlugs.has(resolved.slug)) continue;
    const network =
      resolved && (perSlug.get(resolved.slug) ?? 0) >= MIN_STATIONS_PER_NETWORK
        ? resolved
        : OTHER_NETWORK;

    const near = nearestPlace(lat, lon, places);
    const city =
      (near && near.km <= MAX_CITY_DISTANCE_KM ? near.place.name : undefined) ??
      tags['addr:city'] ??
      tags['addr:place'] ??
      near?.place.name ??
      'Невідомо';
    const region = near && near.km <= MAX_CITY_DISTANCE_KM * 2 ? near.place.region : undefined;

    const street = [tags['addr:street'], tags['addr:housenumber']].filter(Boolean).join(', ');
    const address = tags['addr:full'] ?? (street ? `${city}, ${street}` : city);

    const brand = network === OTHER_NETWORK ? (tags.brand ?? tags.name ?? 'АЗС') : network.name;

    stations.push({
      externalId: `${el.type}/${el.id}`,
      name: (street ? `${brand}, ${street}` : `${brand} ${city}`).slice(0, 120),
      address,
      city,
      region,
      latitude: lat,
      longitude: lon,
      network,
      fuels: null,
    });
  }

  return stations;
}

export class OsmAdapter implements FuelSourceAdapter {
  readonly source = 'osm';
  readonly providesPrices = false;
  readonly providesAvailability = false;
  /** Overpass queries for the whole country are heavy; weekly is plenty for station locations. */
  readonly minSyncIntervalMinutes = 7 * 24 * 60;

  private readonly logger = new Logger(OsmAdapter.name);
  private readonly excludedSlugs: ReadonlySet<string>;

  /** @param excludedSlugs networks that have their own adapter */
  constructor(excludedSlugs: Iterable<string>) {
    this.excludedSlugs = new Set(excludedSlugs);
  }

  private async overpass(query: string): Promise<OsmElement[]> {
    let lastError: unknown;
    for (const url of OVERPASS_MIRRORS) {
      try {
        const res = await fetchJson<{ elements: OsmElement[] }>(
          `${url}?data=${encodeURIComponent(query)}`,
          { timeoutMs: 300_000, retries: 0 },
        );
        return res.elements;
      } catch (error) {
        lastError = error;
        this.logger.warn(`Overpass ${new URL(url).host}: ${(error as Error).message}`);
      }
    }
    throw lastError instanceof Error ? lastError : new Error(String(lastError));
  }

  async fetchSnapshot(): Promise<FuelSourceSnapshot> {
    const observedAt = new Date();
    // One after another: Overpass limits concurrent queries per client.
    const fuel = await this.overpass(FUEL_QUERY);
    const places = (await this.overpass(PLACES_QUERY))
      .map(toOsmPlace)
      .filter((p): p is OsmPlace => p !== null);

    return { observedAt, stations: buildOsmStations(fuel, places, this.excludedSlugs) };
  }
}
