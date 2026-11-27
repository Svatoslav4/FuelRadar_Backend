import { Injectable } from '@nestjs/common';
import { FuelType } from '@prisma/client';
import { stationName } from '../address.js';
import { fetchJson, parsePrice } from '../http.js';
import type {
  ExternalFuel,
  ExternalStation,
  FuelSourceAdapter,
  FuelSourceSnapshot,
} from '../interfaces/fuel-source.adapter.js';

/*
 * okko.ua is a Nuxt site backed by its own JSON API (not documented):
 *   /api/uk/type/gas_stations  every station with the fuels it sells
 *   /api/uk/fuels              the "fuels" page, whose bullets block holds the network-wide prices
 * OKKO has one price per fuel across the network, so each station gets that price for every fuel it sells.
 */
const STATIONS_URL = 'https://www.okko.ua/api/uk/type/gas_stations';
const FUELS_URL = 'https://www.okko.ua/api/uk/fuels';

export interface OkkoStation {
  id: number;
  attributes: {
    Cod_AZK?: number;
    Adresa?: string; // "вул. Юрія Іллєнка , 48-а АЗК №69"
    Typ_naselenogo_punktu?: string; // "м."
    Naselenyy_punkt?: string; // "Київ"
    coordinates?: { lat: number; lng: number };
    fuel_type?: { attributes: { code: string } }[];
  };
}

export interface OkkoFuelsPage {
  data: {
    layout?: {
      componentName?: string;
      data?: { bullets?: { items?: { fuel_code: string; price: string }[] } };
    }[];
  };
}

/** Codes in station.fuel_type. AdBlue and unknown codes are skipped. */
const STATION_FUEL_MAP: Record<string, FuelType> = {
  A92_EVRO: FuelType.GASOLINE_92,
  A95_EVRO: FuelType.GASOLINE_95,
  PULLS95: FuelType.GASOLINE_95_PLUS,
  PULLS100: FuelType.GASOLINE_100,
  DP_EVRO: FuelType.DIESEL,
  PULLS_DIESEL: FuelType.DIESEL_PLUS,
  GAS: FuelType.LPG,
};

/** `fuel_code` in the price list. */
const PRICE_FUEL_MAP: Record<string, FuelType> = {
  'A-92': FuelType.GASOLINE_92,
  'A-95': FuelType.GASOLINE_95,
  'PULLS 95': FuelType.GASOLINE_95_PLUS,
  'PULLS 100': FuelType.GASOLINE_100,
  DP: FuelType.DIESEL,
  'PULLS DIESEL': FuelType.DIESEL_PLUS,
  SPBT: FuelType.LPG,
  GAS: FuelType.LPG,
};

export function parseOkkoPrices(page: OkkoFuelsPage): Map<FuelType, number> {
  const prices = new Map<FuelType, number>();
  const items = (page.data.layout ?? []).flatMap((block) => block.data?.bullets?.items ?? []);

  for (const item of items) {
    const fuelType = PRICE_FUEL_MAP[item.fuel_code.trim().toUpperCase()];
    const price = parsePrice(item.price);
    if (fuelType && price !== null) prices.set(fuelType, price);
  }

  return prices;
}

export function toOkkoStation(
  item: OkkoStation,
  prices: Map<FuelType, number>,
): ExternalStation | null {
  const a = item.attributes;
  if (
    !a.coordinates ||
    !Number.isFinite(a.coordinates.lat) ||
    !Number.isFinite(a.coordinates.lng)
  ) {
    return null;
  }

  const city = a.Naselenyy_punkt?.trim() || 'Невідомо';
  // "пр. Орлика Пилипа, 23 А АЗК №65," → "пр. Орлика Пилипа, 23 А"
  const street = (a.Adresa ?? '')
    .replace(/\s*АЗК\s*№\s*\d+\s*,?\s*$/i, '')
    .replace(/\s+,/g, ',')
    .replace(/\s+/g, ' ')
    .trim();
  const locality = `${a.Typ_naselenogo_punktu?.trim() ?? ''} ${city}`.trim();

  const fuels: ExternalFuel[] = [];
  for (const { attributes } of a.fuel_type ?? []) {
    const fuelType = STATION_FUEL_MAP[attributes.code.trim().toUpperCase()];
    const price = fuelType && prices.get(fuelType);
    if (fuelType && price && !fuels.some((f) => f.fuelType === fuelType)) {
      fuels.push({ fuelType, price, currency: 'UAH' });
    }
  }

  return {
    externalId: String(a.Cod_AZK ?? item.id),
    name: stationName('OKKO', street || undefined, city),
    address: street ? `${locality}, ${street}` : locality,
    city,
    latitude: a.coordinates.lat,
    longitude: a.coordinates.lng,
    fuels,
  };
}

@Injectable()
export class OkkoAdapter implements FuelSourceAdapter {
  readonly source = 'okko';
  readonly network = { name: 'OKKO', slug: 'okko' };

  async fetchSnapshot(): Promise<FuelSourceSnapshot> {
    const observedAt = new Date();
    const [list, fuelsPage] = await Promise.all([
      fetchJson<{ collection: OkkoStation[] }>(STATIONS_URL, { timeoutMs: 60_000 }),
      fetchJson<OkkoFuelsPage>(FUELS_URL),
    ]);

    const prices = parseOkkoPrices(fuelsPage);
    if (prices.size === 0) {
      // Without prices every station would look like it sells nothing.
      throw new Error('OKKO price list is empty; the fuels page layout may have changed');
    }

    const stations = list.collection
      .map((item) => toOkkoStation(item, prices))
      .filter((s): s is ExternalStation => s !== null);

    return { observedAt, stations };
  }
}
