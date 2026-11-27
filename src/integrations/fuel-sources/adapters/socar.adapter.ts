import { Injectable } from '@nestjs/common';
import { FuelType } from '@prisma/client';
import { parseUaAddress } from '../address.js';
import { fetchJson, parsePrice } from '../http.js';
import type {
  ExternalFuel,
  ExternalStation,
  FuelSourceAdapter,
  FuelSourceSnapshot,
} from '../interfaces/fuel-source.adapter.js';

/* The JSON:API endpoint behind socar.ua/map; it rejects plain `Accept: application/json`. */
const API_URL = 'https://socar.ua/api/map/stations';

export interface SocarStation {
  id: string;
  attributes: {
    title: string; // "SOCAR 01001"
    address: string; // "Одеська обл., м. Одеса, вул. Лиманна 28"
    marker?: { lat: number; lng: number };
    fuelPrices?: { name: string; price: string }[];
  };
}

const FUEL_MAP: Record<string, FuelType> = {
  'A 92': FuelType.GASOLINE_92,
  'A 95': FuelType.GASOLINE_95,
  'NANO 95': FuelType.GASOLINE_95_PLUS,
  'NANO 98': FuelType.GASOLINE_98,
  'NANO 100': FuelType.GASOLINE_100,
  'NANO ДП': FuelType.DIESEL,
  ДП: FuelType.DIESEL,
  'DIESEL NANO EXTRO': FuelType.DIESEL_PLUS,
  LPG: FuelType.LPG,
  ГАЗ: FuelType.LPG,
};

export function mapSocarFuels(
  fuels: SocarStation['attributes']['fuelPrices'] = [],
): ExternalFuel[] {
  const byType = new Map<FuelType, ExternalFuel>();

  for (const fuel of fuels) {
    // "А" may come in Cyrillic; normalise to Latin before the lookup.
    const name = fuel.name.trim().toUpperCase().replace(/^А/, 'A').replace(/\s+/g, ' ');
    const fuelType = FUEL_MAP[name];
    const price = parsePrice(fuel.price);
    if (!fuelType || price === null) continue;

    const existing = byType.get(fuelType);
    if (!existing || price < existing.price) {
      byType.set(fuelType, { fuelType, price, currency: 'UAH' });
    }
  }

  return [...byType.values()];
}

export function toSocarStation(item: SocarStation): ExternalStation | null {
  const { title, marker, fuelPrices } = item.attributes;
  if (!marker || !Number.isFinite(marker.lat) || !Number.isFinite(marker.lng)) return null;

  const { address, city, region } = parseUaAddress(item.attributes.address);

  return {
    externalId: item.id,
    name: title.trim() || `SOCAR ${city}`,
    address,
    city,
    region,
    latitude: marker.lat,
    longitude: marker.lng,
    fuels: mapSocarFuels(fuelPrices),
  };
}

@Injectable()
export class SocarAdapter implements FuelSourceAdapter {
  readonly source = 'socar';
  readonly network = { name: 'SOCAR', slug: 'socar' };

  async fetchSnapshot(): Promise<FuelSourceSnapshot> {
    const observedAt = new Date();
    const res = await fetchJson<{ data: SocarStation[] }>(API_URL, {
      headers: { Accept: 'application/vnd.api+json' },
      timeoutMs: 30_000,
    });

    const stations = res.data.map(toSocarStation).filter((s): s is ExternalStation => s !== null);

    return { observedAt, stations };
  }
}
