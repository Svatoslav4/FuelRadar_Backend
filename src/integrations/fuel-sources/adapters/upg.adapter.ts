import { Injectable } from '@nestjs/common';
import { FuelType } from '@prisma/client';
import { normalizeRegion, parseUaAddress, stationName } from '../address.js';
import { extractJsonAssignment, fetchText, parsePrice } from '../http.js';
import type {
  ExternalFuel,
  ExternalStation,
  FuelSourceAdapter,
  FuelSourceSnapshot,
} from '../interfaces/fuel-source.adapter.js';

/*
 * upg.ua has no public API; its station map page embeds the full station list with per-station
 * prices as `var objmap = {...}`.
 */
const PAGE_URL = 'https://upg.ua/merezha_azk/';

export interface UpgStation {
  id: number;
  Active: boolean;
  Latitude: string;
  Longitude: string;
  FullName: string; // "АЗК №2 цілодобово"
  Address: string;
  Region?: string; // "Рівненська"
  FuelsAsArray?: { id: number; Title: string; Price: string }[];
}

const FUEL_MAP: Record<string, FuelType> = {
  'A-95': FuelType.GASOLINE_95,
  'А-95': FuelType.GASOLINE_95,
  UPG95: FuelType.GASOLINE_95_PLUS,
  UPG100: FuelType.GASOLINE_100,
  'EURO DIESEL': FuelType.DIESEL,
  'DP EURO': FuelType.DIESEL,
  ДП: FuelType.DIESEL,
  'ARCTIC DIESEL': FuelType.DIESEL,
  UPGDIESEL: FuelType.DIESEL_PLUS,
  ГАЗ: FuelType.LPG,
  GAS: FuelType.LPG,
};

export function mapUpgFuels(fuels: UpgStation['FuelsAsArray'] = []): ExternalFuel[] {
  const byType = new Map<FuelType, ExternalFuel>();

  for (const fuel of fuels) {
    const fuelType = FUEL_MAP[fuel.Title.trim().toUpperCase()];
    const price = parsePrice(fuel.Price);
    if (!fuelType || price === null) continue;

    const existing = byType.get(fuelType);
    if (!existing || price < existing.price) {
      byType.set(fuelType, { fuelType, price, currency: 'UAH' });
    }
  }

  return [...byType.values()];
}

/** Null for inactive stations and ones without usable coordinates. */
export function toUpgStation(item: UpgStation): ExternalStation | null {
  const latitude = Number(item.Latitude);
  const longitude = Number(item.Longitude);
  if (!item.Active || !latitude || !longitude) return null;

  const { address, city, region, street } = parseUaAddress(item.Address);
  const number = item.FullName.match(/№\s*\d+/)?.[0].replace(/\s/g, '');

  return {
    externalId: String(item.id),
    name: number ? `UPG ${number}` : stationName('UPG', street, city),
    address,
    city,
    region: normalizeRegion(item.Region) ?? region,
    latitude,
    longitude,
    fuels: mapUpgFuels(item.FuelsAsArray),
  };
}

export function parseUpgPage(html: string): ExternalStation[] {
  const { data } = extractJsonAssignment<{ data: UpgStation[] }>(html, 'var objmap =');
  return data.map(toUpgStation).filter((s): s is ExternalStation => s !== null);
}

@Injectable()
export class UpgAdapter implements FuelSourceAdapter {
  readonly source = 'upg';
  readonly network = { name: 'UPG', slug: 'upg' };

  async fetchSnapshot(): Promise<FuelSourceSnapshot> {
    const observedAt = new Date();
    const html = await fetchText(PAGE_URL, { timeoutMs: 30_000 });
    return { observedAt, stations: parseUpgPage(html) };
  }
}
