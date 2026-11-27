import { Injectable, Logger } from '@nestjs/common';
import { FuelType } from '@prisma/client';
import { normalizeRegion, stationName } from '../address.js';
import { extractJsonAssignment, fetchText, mapWithConcurrency, parsePrice } from '../http.js';
import type {
  ExternalFuel,
  ExternalStation,
  FuelSourceAdapter,
  FuelSourceSnapshot,
} from '../interfaces/fuel-source.adapter.js';

/*
 * klo.ua (WordPress) has no API. The home page carries:
 *   - the network-wide price list (`.price-item__title` / `.price-item__value`);
 *   - station coordinates in `var mmm_maps = [...]` (Map Multi Marker plugin).
 * Each marker's address comes from admin-ajax.php (action mmm_async_content_marker).
 * KLO does not say which fuels each station sells, so the network prices are applied to every
 * station and availability is not reported.
 */
const HOME_URL = 'https://www.klo.ua/';
const AJAX_URL = 'https://www.klo.ua/wp-admin/admin-ajax.php';
const DETAIL_CONCURRENCY = 4;

const FUEL_MAP: Record<string, FuelType> = {
  'А-92': FuelType.GASOLINE_92,
  'А-95': FuelType.GASOLINE_95,
  'EURO 95': FuelType.GASOLINE_95,
  'VENTUS 95': FuelType.GASOLINE_95_PLUS,
  'F 100': FuelType.GASOLINE_100,
  'DIESEL EURO': FuelType.DIESEL,
  'DIESEL VENTUS': FuelType.DIESEL_PLUS,
  ГАЗ: FuelType.LPG,
};

const stripTags = (html: string) =>
  html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** The lowest price per fuel type from the home page price list. */
export function parseKloPrices(html: string): ExternalFuel[] {
  const byType = new Map<FuelType, ExternalFuel>();
  const re =
    /price-item__title[^>]*>([\s\S]*?)<\/[a-z0-9]+>[\s\S]*?price-item__value[^>]*>([\s\S]*?)<\/[a-z0-9]+>/gi;

  for (const [, rawTitle, rawValue] of html.matchAll(re)) {
    // Latin "A" and Cyrillic "А" are both used; normalise to Cyrillic like the map keys.
    const title = stripTags(rawTitle).toUpperCase().replace(/^A-/, 'А-');
    const fuelType = FUEL_MAP[title];
    const price = parsePrice(stripTags(rawValue));
    if (!fuelType || price === null) continue;

    const existing = byType.get(fuelType);
    if (!existing || price < existing.price) {
      byType.set(fuelType, { fuelType, price, currency: 'UAH' });
    }
  }

  return [...byType.values()];
}

export interface KloMarker {
  id: number;
  lat: number;
  lng: number;
}

export function parseKloMarkers(html: string): KloMarker[] {
  const maps = extractJsonAssignment<{ markers?: KloMarker[] }[]>(html, 'var mmm_maps =');
  return maps.flatMap((m) => m.markers ?? []);
}

export interface KloAddress {
  address: string;
  city: string;
  region?: string;
  street?: string;
}

/**
 * "7-й км траси Київ-Одеса, Чабани, Украина, 07000" → street "7-й км траси Київ-Одеса", city "Чабани".
 * The city is the last part once the country, postcode and region are dropped.
 */
export function parseKloAddress(detailHtml: string): KloAddress | null {
  const match = detailHtml.match(/class="adresse"[^>]*>([\s\S]*?)<\/li>/i);
  if (!match) return null;

  const parts = stripTags(match[1])
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  const region = parts.find((p) => /(^|\s)обл/i.test(p));
  const rest = parts.filter(
    (p) =>
      p !== region &&
      !/^(Україна|Украина|Ukraine)$/i.test(p) &&
      !/^\d{5}$/.test(p) &&
      !/^(м\.?|с\.?|смт\.?|пгт\.?|село|місто)$/i.test(p), // a locality type split off by a comma
  );
  if (rest.length === 0) return null;

  const city =
    rest.length > 1
      ? rest[rest.length - 1].replace(/^(м\.|с\.|смт\.?|пгт\.?)\s*/i, '')
      : 'Невідомо';
  const street = rest.length > 1 ? rest.slice(0, -1).join(', ') : rest[0];

  return {
    address: parts
      .filter((p) => !/^(Україна|Украина|Ukraine)$/i.test(p) && !/^\d{5}$/.test(p))
      .join(', '),
    city,
    region: /^Київ$/i.test(city) ? 'Київ' : normalizeRegion(region),
    street,
  };
}

@Injectable()
export class KloAdapter implements FuelSourceAdapter {
  readonly source = 'klo';
  readonly network = { name: 'KLO', slug: 'klo' };
  readonly providesAvailability = false;

  private readonly logger = new Logger(KloAdapter.name);

  async fetchSnapshot(): Promise<FuelSourceSnapshot> {
    const observedAt = new Date();
    const html = await fetchText(HOME_URL, { timeoutMs: 30_000 });

    const prices = parseKloPrices(html);
    if (prices.length === 0) {
      throw new Error('KLO price list is empty; the home page layout may have changed');
    }

    const markers = parseKloMarkers(html).filter(
      (m) => Number.isFinite(m.lat) && Number.isFinite(m.lng),
    );

    const stations = await mapWithConcurrency(markers, DETAIL_CONCURRENCY, async (m) => {
      let parsed: ReturnType<typeof parseKloAddress> = null;
      try {
        const detail = await fetchText(AJAX_URL, {
          method: 'POST',
          form: { action: 'mmm_async_content_marker', id: String(m.id) },
        });
        parsed = parseKloAddress(detail);
      } catch (error) {
        this.logger.warn(`KLO marker ${m.id}: ${(error as Error).message}`);
      }

      const city = parsed?.city ?? 'Невідомо';
      const station: ExternalStation = {
        externalId: String(m.id),
        name: stationName('KLO', parsed?.street, city),
        address: parsed?.address ?? `${m.lat}, ${m.lng}`,
        city,
        region: parsed?.region,
        latitude: m.lat,
        longitude: m.lng,
        fuels: prices,
      };
      return station;
    });

    return { observedAt, stations };
  }
}
