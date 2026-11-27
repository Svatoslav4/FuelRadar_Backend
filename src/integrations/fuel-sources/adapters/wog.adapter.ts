import { Injectable, Logger } from '@nestjs/common';
import { FuelType } from '@prisma/client';
import { parseUaAddress, stationName } from '../address.js';
import { fetchJson, mapWithConcurrency } from '../http.js';
import type {
  ExternalFuel,
  ExternalStation,
  FuelSourceAdapter,
  FuelSourceSnapshot,
} from '../interfaces/fuel-source.adapter.js';

/* Shapes of the public api.wog.ua responses (only the fields we use). */
export interface WogFuel {
  id: number;
  name: string; // "95", "ДП", "ГАЗ", "100", "AdBlue"
  brand?: string; // "Mustang Євро5-Е10", "Євро5", ...
  price: number; // kopecks
}

export interface WogStationListItem {
  id: number;
  name: string; // full address
  city?: string;
  coordinates: { latitude: number; longitude: number };
}

export interface WogStationDetails extends WogStationListItem {
  fuels?: WogFuel[];
}

const API_URL = 'https://api.wog.ua/fuel_stations';
const DETAIL_CONCURRENCY = 4;

/** Maps a WOG product to our FuelType; null for non-fuel products (AdBlue) or unknown names. */
export function mapWogFuel(fuel: Pick<WogFuel, 'name' | 'brand'>): FuelType | null {
  const name = fuel.name.trim().toUpperCase();
  const premium = /MUSTANG/i.test(fuel.brand ?? '');

  switch (name) {
    case '92':
      return FuelType.GASOLINE_92;
    case '95':
      return premium ? FuelType.GASOLINE_95_PLUS : FuelType.GASOLINE_95;
    case '98':
      return FuelType.GASOLINE_98;
    case '100':
      return FuelType.GASOLINE_100;
    case 'ДП':
      return premium ? FuelType.DIESEL_PLUS : FuelType.DIESEL;
    case 'ГАЗ':
      return FuelType.LPG;
    default:
      return null;
  }
}

export function mapWogFuels(fuels: WogFuel[]): ExternalFuel[] {
  const byType = new Map<FuelType, ExternalFuel>();

  for (const fuel of fuels) {
    const fuelType = mapWogFuel(fuel);
    if (!fuelType || !(fuel.price > 0)) continue;

    const price = Math.round(fuel.price) / 100;
    const existing = byType.get(fuelType);
    if (!existing || price < existing.price) {
      byType.set(fuelType, { fuelType, price, currency: 'UAH' });
    }
  }

  return [...byType.values()];
}

/** WOG gives one address string; the parser is shared with other Ukrainian sources. */
export const parseWogAddress = parseUaAddress;

export function toExternalStation(
  item: WogStationListItem,
  fuels: ExternalFuel[] | null,
): ExternalStation {
  const { address, city, region, street } = parseWogAddress(item.name, item.city);

  return {
    externalId: String(item.id),
    // Street + house number only; WOG often appends directions ("в бік ...") which stay in `address`.
    name: stationName('WOG', street, city),
    address,
    city,
    region,
    latitude: item.coordinates.latitude,
    longitude: item.coordinates.longitude,
    fuels,
  };
}

@Injectable()
export class WogAdapter implements FuelSourceAdapter {
  readonly source = 'wog';
  readonly network = { name: 'WOG', slug: 'wog' };

  private readonly logger = new Logger(WogAdapter.name);

  async fetchSnapshot(): Promise<FuelSourceSnapshot> {
    const observedAt = new Date();

    const list = await fetchJson<{ data: { stations: WogStationListItem[] } }>(API_URL);
    const items = list.data.stations.filter(
      (s) => s.coordinates && Number.isFinite(s.coordinates.latitude),
    );

    const stations = await mapWithConcurrency(items, DETAIL_CONCURRENCY, async (item) => {
      try {
        const details = await fetchJson<{ data: WogStationDetails }>(`${API_URL}/${item.id}`);
        return toExternalStation(item, mapWogFuels(details.data.fuels ?? []));
      } catch (error) {
        this.logger.warn(`WOG station ${item.id}: ${(error as Error).message}`);
        return toExternalStation(item, null);
      }
    });

    return { observedAt, stations };
  }
}
