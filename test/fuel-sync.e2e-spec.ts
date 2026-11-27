// Requires a running database (pnpm db:up && pnpm db:deploy).
import { AvailabilityStatus, FuelType, StationStatus } from '@prisma/client';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { FuelSyncService } from '../src/integrations/fuel-sources/fuel-sync.service.js';
import type {
  ExternalStation,
  FuelSourceAdapter,
  FuelSourceSnapshot,
} from '../src/integrations/fuel-sources/interfaces/fuel-source.adapter.js';

const SOURCE = 'e2e-test-source';

class FakeAdapter implements FuelSourceAdapter {
  readonly source = SOURCE;
  readonly network = { name: 'E2E Test Network', slug: 'e2e-test-network' };
  stations: ExternalStation[] = [];

  fetchSnapshot(): Promise<FuelSourceSnapshot> {
    return Promise.resolve({ observedAt: new Date(), stations: this.stations });
  }
}

const station = (externalId: string, fuels: ExternalStation['fuels']): ExternalStation => ({
  externalId,
  name: `Test ${externalId}`,
  address: `Test street ${externalId}`,
  city: 'Testcity',
  latitude: 50.1,
  longitude: 30.1,
  fuels,
});

describe('FuelSyncService.apply (e2e)', () => {
  const prisma = new PrismaService();
  const adapter = new FakeAdapter();
  const sync = new FuelSyncService(prisma, [adapter]);

  async function cleanup() {
    await prisma.station.deleteMany({ where: { externalSource: SOURCE } });
    await prisma.network.deleteMany({ where: { slug: adapter.network.slug } });
  }

  beforeAll(async () => {
    await prisma.$connect();
    await cleanup();
  });

  afterAll(async () => {
    await cleanup();
    await prisma.$disconnect();
  });

  it('creates stations, prices and availability on the first run', async () => {
    adapter.stations = [
      station('1', [
        { fuelType: FuelType.GASOLINE_95, price: 55.5, currency: 'UAH' },
        { fuelType: FuelType.DIESEL, price: 54, currency: 'UAH' },
      ]),
      station('2', [{ fuelType: FuelType.LPG, price: 33.9, currency: 'UAH' }]),
    ];

    const counters = await sync.apply(adapter, await adapter.fetchSnapshot());

    expect(counters).toMatchObject({
      stationsSeen: 2,
      stationsCreated: 2,
      stationsUpdated: 0,
      pricesCreated: 3,
      availabilityCreated: 3,
    });
  });

  it('writes nothing when nothing changed', async () => {
    const counters = await sync.apply(adapter, await adapter.fetchSnapshot());

    expect(counters).toMatchObject({
      stationsCreated: 0,
      stationsUpdated: 0,
      stationsDeactivated: 0,
      pricesCreated: 0,
      availabilityCreated: 0,
    });
  });

  it('records changes and deactivates stations that disappeared', async () => {
    adapter.stations = [
      // price changed, diesel no longer sold
      station('1', [{ fuelType: FuelType.GASOLINE_95, price: 56.1, currency: 'UAH' }]),
      // details failed: prices and availability must stay untouched
      { ...station('3', null) },
    ];

    const counters = await sync.apply(adapter, await adapter.fetchSnapshot());

    expect(counters).toMatchObject({
      stationsCreated: 1,
      stationsDeactivated: 1,
      pricesCreated: 1,
      availabilityCreated: 1,
      detailErrors: 1,
    });

    const s1 = await prisma.station.findUniqueOrThrow({
      where: { externalSource_externalId: { externalSource: SOURCE, externalId: '1' } },
      include: {
        availabilities: { where: { fuelType: FuelType.DIESEL }, orderBy: { observedAt: 'desc' } },
      },
    });
    expect(s1.availabilities[0].status).toBe(AvailabilityStatus.UNAVAILABLE);

    const s2 = await prisma.station.findUniqueOrThrow({
      where: { externalSource_externalId: { externalSource: SOURCE, externalId: '2' } },
    });
    expect(s2.status).toBe(StationStatus.INACTIVE);
  });

  it('refuses an empty snapshot instead of deactivating everything', async () => {
    adapter.stations = [];
    await expect(sync.apply(adapter, await adapter.fetchSnapshot())).rejects.toThrow('no stations');
  });
});

/** Like OpenStreetMap: several networks in one source, locations only. */
class FakeLocationsAdapter implements FuelSourceAdapter {
  readonly source = 'e2e-test-locations';
  readonly providesPrices = false;
  readonly providesAvailability = false;
  stations: ExternalStation[] = [];

  fetchSnapshot(): Promise<FuelSourceSnapshot> {
    return Promise.resolve({ observedAt: new Date(), stations: this.stations });
  }
}

describe('FuelSyncService.apply with a multi-network, location-only source (e2e)', () => {
  const prisma = new PrismaService();
  const adapter = new FakeLocationsAdapter();
  const sync = new FuelSyncService(prisma, [adapter]);
  const networkA = { name: 'E2E Network A', slug: 'e2e-network-a' };
  const networkB = { name: 'E2E Network B', slug: 'e2e-network-b' };

  async function cleanup() {
    await prisma.station.deleteMany({ where: { externalSource: adapter.source } });
    await prisma.network.deleteMany({ where: { slug: { in: [networkA.slug, networkB.slug] } } });
  }

  beforeAll(async () => {
    await prisma.$connect();
    await cleanup();
  });

  afterAll(async () => {
    await cleanup();
    await prisma.$disconnect();
  });

  it('creates each station in its own network and writes no prices', async () => {
    adapter.stations = [
      { ...station('a1', null), network: networkA },
      { ...station('a2', null), network: networkA },
      { ...station('b1', null), network: networkB },
    ];

    const counters = await sync.apply(adapter, await adapter.fetchSnapshot());

    expect(counters).toMatchObject({
      stationsCreated: 3,
      pricesCreated: 0,
      availabilityCreated: 0,
      detailErrors: 0, // fuels: null is normal for a location-only source
    });

    const b1 = await prisma.station.findUniqueOrThrow({
      where: { externalSource_externalId: { externalSource: adapter.source, externalId: 'b1' } },
      include: { network: true },
    });
    expect(b1.network.slug).toBe(networkB.slug);
  });

  it('moves a station when its network changes', async () => {
    adapter.stations[0] = { ...adapter.stations[0], network: networkB };

    const counters = await sync.apply(adapter, await adapter.fetchSnapshot());
    expect(counters.stationsUpdated).toBe(1);

    const a1 = await prisma.station.findUniqueOrThrow({
      where: { externalSource_externalId: { externalSource: adapter.source, externalId: 'a1' } },
      include: { network: true },
    });
    expect(a1.network.slug).toBe(networkB.slug);
  });
});
