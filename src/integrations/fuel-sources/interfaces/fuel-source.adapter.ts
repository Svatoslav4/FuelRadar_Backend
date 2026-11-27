import type { FuelType } from '@prisma/client';

export interface ExternalFuel {
  fuelType: FuelType;
  /** Price per litre in `currency`. */
  price: number;
  currency: string;
}

export interface ExternalNetwork {
  name: string;
  slug: string;
  logoUrl?: string;
}

export interface ExternalStation {
  /** Station id inside the source; together with the adapter's `source` it identifies the station. */
  externalId: string;
  name: string;
  address: string;
  city: string;
  region?: string;
  latitude: number;
  longitude: number;
  /** The station's network when the source covers several (e.g. OpenStreetMap); defaults to the adapter's. */
  network?: ExternalNetwork;
  /**
   * Fuels currently sold at the station.
   * `null` means the details could not be fetched this run; prices and availability are left untouched.
   */
  fuels: ExternalFuel[] | null;
}

export interface FuelSourceSnapshot {
  observedAt: Date;
  /** The full list of the source's stations. Stations missing from it are marked INACTIVE. */
  stations: ExternalStation[];
}

/** One implementation per external data source. Register it in FuelSourcesModule. */
export interface FuelSourceAdapter {
  /** Stable machine name stored in Station.externalSource and FuelPrice.source, e.g. "wog". */
  readonly source: string;
  /**
   * The network the source's stations belong to; created on the first sync.
   * Optional only for multi-network sources, where every station sets its own `network`.
   */
  readonly network?: ExternalNetwork;
  /** False for location-only sources: prices and availability are never written. Default true. */
  readonly providesPrices?: boolean;
  /**
   * False when `fuels` is the network's price list rather than what the station actually sells
   * (e.g. KLO): prices are written, availability is not. Default true.
   */
  readonly providesAvailability?: boolean;
  /** The scheduler skips the source if its last successful sync is more recent than this. */
  readonly minSyncIntervalMinutes?: number;
  fetchSnapshot(): Promise<FuelSourceSnapshot>;
}
