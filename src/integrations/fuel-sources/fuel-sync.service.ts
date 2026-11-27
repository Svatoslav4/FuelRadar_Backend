import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  OnApplicationBootstrap,
} from '@nestjs/common';
import {
  AvailabilityStatus,
  FuelType,
  Prisma,
  StationStatus,
  SyncRunStatus,
  type FuelSyncRun,
} from '@prisma/client';
import { randomUUID } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service.js';
import type {
  ExternalNetwork,
  ExternalStation,
  FuelSourceAdapter,
  FuelSourceSnapshot,
} from './interfaces/fuel-source.adapter.js';

/** DI token for the list of registered FuelSourceAdapter implementations. */
export const FUEL_SOURCE_ADAPTERS = Symbol('FUEL_SOURCE_ADAPTERS');

type SyncCounters = Pick<
  FuelSyncRun,
  | 'stationsSeen'
  | 'stationsCreated'
  | 'stationsUpdated'
  | 'stationsDeactivated'
  | 'pricesCreated'
  | 'availabilityCreated'
  | 'detailErrors'
>;

const key = (stationId: string, fuelType: FuelType) => `${stationId}:${fuelType}`;
const round7 = (n: number) => Math.round(n * 1e7) / 1e7;
const CREATE_CHUNK = 1000;

@Injectable()
export class FuelSyncService implements OnApplicationBootstrap {
  private readonly logger = new Logger(FuelSyncService.name);
  private readonly running = new Set<string>();

  constructor(
    private readonly prisma: PrismaService,
    @Inject(FUEL_SOURCE_ADAPTERS) private readonly adapters: FuelSourceAdapter[],
  ) {}

  /** Runs left RUNNING by a crash or restart can never finish. */
  async onApplicationBootstrap() {
    await this.prisma.fuelSyncRun.updateMany({
      where: { status: SyncRunStatus.RUNNING },
      data: {
        status: SyncRunStatus.FAILED,
        error: 'Interrupted by restart',
        finishedAt: new Date(),
      },
    });
  }

  get sources(): string[] {
    return this.adapters.map((a) => a.source);
  }

  isRunning(source: string) {
    return this.running.has(source);
  }

  private getAdapter(source: string): FuelSourceAdapter {
    const adapter = this.adapters.find((a) => a.source === source);
    if (!adapter) {
      throw new NotFoundException(`Unknown fuel source "${source}"`);
    }
    return adapter;
  }

  async listSources() {
    return Promise.all(
      this.adapters.map(async (adapter) => ({
        source: adapter.source,
        network: adapter.network ?? null,
        providesPrices: adapter.providesPrices !== false,
        running: this.isRunning(adapter.source),
        stations: await this.prisma.station.count({ where: { externalSource: adapter.source } }),
        lastRun: await this.prisma.fuelSyncRun.findFirst({
          where: { source: adapter.source },
          orderBy: { startedAt: 'desc' },
        }),
      })),
    );
  }

  listRuns(source?: string, limit = 20) {
    return this.prisma.fuelSyncRun.findMany({
      where: { source },
      orderBy: { startedAt: 'desc' },
      take: limit,
    });
  }

  /** When the source last synced successfully; the scheduler uses it for minSyncIntervalMinutes. */
  async lastSuccessAt(source: string): Promise<Date | null> {
    const run = await this.prisma.fuelSyncRun.findFirst({
      where: { source, status: SyncRunStatus.SUCCESS },
      orderBy: { startedAt: 'desc' },
      select: { startedAt: true },
    });
    return run?.startedAt ?? null;
  }

  minSyncIntervalMinutes(source: string): number | undefined {
    return this.getAdapter(source).minSyncIntervalMinutes;
  }

  async getRun(id: string) {
    const run = await this.prisma.fuelSyncRun.findUnique({ where: { id } });
    if (!run) {
      throw new NotFoundException('Sync run not found');
    }
    return run;
  }

  /** Starts a sync in the background and returns the RUNNING run record right away. */
  async start(source: string): Promise<FuelSyncRun> {
    const adapter = this.getAdapter(source);

    if (this.running.has(source)) {
      throw new ConflictException(`Sync for "${source}" is already running`);
    }
    this.running.add(source);

    try {
      const run = await this.prisma.fuelSyncRun.create({ data: { source } });
      this.execute(adapter, run.id).catch((error: Error) =>
        this.logger.error(`Sync "${source}" could not record its result: ${error.message}`),
      );
      return run;
    } catch (error) {
      this.running.delete(source);
      throw error;
    }
  }

  /** Runs a sync to completion; used by the scheduler. Never throws. */
  async runAndWait(source: string): Promise<FuelSyncRun | null> {
    if (this.running.has(source)) {
      this.logger.warn(`Skipping scheduled sync for "${source}": previous run still in progress`);
      return null;
    }
    const adapter = this.getAdapter(source);
    this.running.add(source);

    try {
      const run = await this.prisma.fuelSyncRun.create({ data: { source } });
      return await this.execute(adapter, run.id);
    } catch (error) {
      this.running.delete(source);
      this.logger.error(`Sync "${source}" could not run: ${(error as Error).message}`);
      return null;
    }
  }

  private async execute(adapter: FuelSourceAdapter, runId: string): Promise<FuelSyncRun> {
    const startedAt = Date.now();

    try {
      const snapshot = await adapter.fetchSnapshot();
      const counters = await this.apply(adapter, snapshot);

      const run = await this.prisma.fuelSyncRun.update({
        where: { id: runId },
        data: { ...counters, status: SyncRunStatus.SUCCESS, finishedAt: new Date() },
      });

      this.logger.log(
        `Sync "${adapter.source}" done in ${Math.round((Date.now() - startedAt) / 1000)}s: ` +
          `${counters.stationsSeen} stations (+${counters.stationsCreated}, ~${counters.stationsUpdated}, ` +
          `-${counters.stationsDeactivated}), ${counters.pricesCreated} prices, ` +
          `${counters.availabilityCreated} availability, ${counters.detailErrors} detail errors`,
      );
      return run;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(`Sync "${adapter.source}" failed: ${message}`);

      return this.prisma.fuelSyncRun.update({
        where: { id: runId },
        data: {
          status: SyncRunStatus.FAILED,
          error: message.slice(0, 2000),
          finishedAt: new Date(),
        },
      });
    } finally {
      this.running.delete(adapter.source);
    }
  }

  /** Writes a snapshot to the database. Exposed for tests. */
  async apply(adapter: FuelSourceAdapter, snapshot: FuelSourceSnapshot): Promise<SyncCounters> {
    if (snapshot.stations.length === 0) {
      // Almost certainly a broken response; don't deactivate every station because of it.
      throw new Error('Source returned no stations');
    }

    const providesPrices = adapter.providesPrices !== false;

    const counters: SyncCounters = {
      stationsSeen: snapshot.stations.length,
      stationsCreated: 0,
      stationsUpdated: 0,
      stationsDeactivated: 0,
      pricesCreated: 0,
      availabilityCreated: 0,
      detailErrors: providesPrices ? snapshot.stations.filter((s) => s.fuels === null).length : 0,
    };

    const networkIds = await this.ensureNetworks(adapter, snapshot);
    const networkIdOf = (ext: ExternalStation) =>
      networkIds.get((ext.network ?? adapter.network)!.slug)!;

    const stationIds = await this.syncStations(adapter.source, networkIdOf, snapshot, counters);
    if (providesPrices) {
      await this.syncPricesAndAvailability(
        adapter.source,
        snapshot,
        stationIds,
        counters,
        adapter.providesAvailability !== false,
      );
    }

    return counters;
  }

  /** Finds or creates every network the snapshot refers to; returns slug → id. */
  private async ensureNetworks(
    adapter: FuelSourceAdapter,
    snapshot: FuelSourceSnapshot,
  ): Promise<Map<string, string>> {
    const wanted = new Map<string, ExternalNetwork>();
    for (const ext of snapshot.stations) {
      const network = ext.network ?? adapter.network;
      if (!network) {
        throw new Error(`Station ${ext.externalId} has no network and the adapter sets none`);
      }
      if (!wanted.has(network.slug)) wanted.set(network.slug, network);
    }

    const ids = new Map<string, string>();
    for (const network of wanted.values()) {
      // Match by name too, so a manually created "WOG" network is reused instead of colliding.
      const existing = await this.prisma.network.findFirst({
        where: { OR: [{ slug: network.slug }, { name: network.name }] },
        select: { id: true },
      });
      const id =
        existing?.id ??
        (
          await this.prisma.network.create({
            data: { name: network.name, slug: network.slug, logoUrl: network.logoUrl },
            select: { id: true },
          })
        ).id;
      ids.set(network.slug, id);
    }
    return ids;
  }

  private async syncStations(
    source: string,
    networkIdOf: (ext: ExternalStation) => string,
    snapshot: FuelSourceSnapshot,
    counters: SyncCounters,
  ): Promise<Map<string, string>> {
    const existing = await this.prisma.station.findMany({ where: { externalSource: source } });
    const byExternalId = new Map(existing.map((s) => [s.externalId!, s]));
    const stationIds = new Map<string, string>();

    const toCreate: Prisma.StationCreateManyInput[] = [];

    for (const ext of snapshot.stations) {
      const current = byExternalId.get(ext.externalId);
      const data = {
        name: ext.name,
        address: ext.address,
        city: ext.city,
        region: ext.region ?? null,
        latitude: round7(ext.latitude),
        longitude: round7(ext.longitude),
        networkId: networkIdOf(ext),
        status: StationStatus.ACTIVE,
      };

      if (!current) {
        const id = randomUUID();
        toCreate.push({ id, ...data, externalSource: source, externalId: ext.externalId });
        stationIds.set(ext.externalId, id);
        continue;
      }

      stationIds.set(ext.externalId, current.id);

      const changed =
        current.name !== data.name ||
        current.address !== data.address ||
        current.city !== data.city ||
        current.region !== data.region ||
        Number(current.latitude) !== data.latitude ||
        Number(current.longitude) !== data.longitude ||
        current.networkId !== data.networkId ||
        current.status !== data.status;

      if (changed) {
        await this.prisma.station.update({ where: { id: current.id }, data });
        counters.stationsUpdated++;
      }
    }

    // Chunked: a first OpenStreetMap import creates thousands of rows, past Postgres' bind-parameter limit.
    for (let i = 0; i < toCreate.length; i += CREATE_CHUNK) {
      await this.prisma.station.createMany({ data: toCreate.slice(i, i + CREATE_CHUNK) });
    }
    counters.stationsCreated = toCreate.length;

    const seen = new Set(snapshot.stations.map((s) => s.externalId));
    const gone = existing.filter(
      (s) => !seen.has(s.externalId!) && s.status === StationStatus.ACTIVE,
    );
    if (gone.length) {
      const { count } = await this.prisma.station.updateMany({
        where: { id: { in: gone.map((s) => s.id) } },
        data: { status: StationStatus.INACTIVE },
      });
      counters.stationsDeactivated = count;
    }

    return stationIds;
  }

  private async syncPricesAndAvailability(
    source: string,
    snapshot: FuelSourceSnapshot,
    stationIds: Map<string, string>,
    counters: SyncCounters,
    withAvailability: boolean,
  ) {
    const withDetails = snapshot.stations.filter(
      (s): s is ExternalStation & { fuels: NonNullable<ExternalStation['fuels']> } =>
        s.fuels !== null,
    );
    const ids = withDetails.map((s) => stationIds.get(s.externalId)!);
    if (ids.length === 0) return;

    const [latestPrices, latestAvailability] = await Promise.all([
      this.prisma.fuelPrice.findMany({
        where: { stationId: { in: ids } },
        distinct: ['stationId', 'fuelType'],
        orderBy: [{ stationId: 'asc' }, { fuelType: 'asc' }, { observedAt: 'desc' }],
        select: { stationId: true, fuelType: true, price: true },
      }),
      this.prisma.fuelAvailability.findMany({
        where: { stationId: { in: ids } },
        distinct: ['stationId', 'fuelType'],
        orderBy: [{ stationId: 'asc' }, { fuelType: 'asc' }, { observedAt: 'desc' }],
        select: { stationId: true, fuelType: true, status: true },
      }),
    ]);

    const priceNow = new Map(
      latestPrices.map((p) => [key(p.stationId, p.fuelType), Number(p.price)]),
    );
    const statusNow = new Map(
      latestAvailability.map((a) => [key(a.stationId, a.fuelType), a.status]),
    );

    const newPrices: Prisma.FuelPriceCreateManyInput[] = [];
    const newAvailability: Prisma.FuelAvailabilityCreateManyInput[] = [];
    const observedAt = snapshot.observedAt;

    for (const ext of withDetails) {
      const stationId = stationIds.get(ext.externalId)!;
      const sold = new Set<FuelType>();

      for (const fuel of ext.fuels) {
        sold.add(fuel.fuelType);
        const k = key(stationId, fuel.fuelType);

        if (priceNow.get(k) !== fuel.price) {
          newPrices.push({
            stationId,
            fuelType: fuel.fuelType,
            price: fuel.price,
            currency: fuel.currency,
            source,
            observedAt,
          });
        }

        if (withAvailability && statusNow.get(k) !== AvailabilityStatus.AVAILABLE) {
          newAvailability.push({
            stationId,
            fuelType: fuel.fuelType,
            status: AvailabilityStatus.AVAILABLE,
            source,
            observedAt,
          });
        }
      }

      // Fuel that was on sale before but is no longer listed.
      if (!withAvailability) continue;
      for (const fuelType of Object.values(FuelType)) {
        if (
          !sold.has(fuelType) &&
          statusNow.get(key(stationId, fuelType)) === AvailabilityStatus.AVAILABLE
        ) {
          newAvailability.push({
            stationId,
            fuelType,
            status: AvailabilityStatus.UNAVAILABLE,
            source,
            observedAt,
          });
        }
      }
    }

    for (let i = 0; i < newPrices.length; i += CREATE_CHUNK) {
      counters.pricesCreated += (
        await this.prisma.fuelPrice.createMany({ data: newPrices.slice(i, i + CREATE_CHUNK) })
      ).count;
    }
    for (let i = 0; i < newAvailability.length; i += CREATE_CHUNK) {
      counters.availabilityCreated += (
        await this.prisma.fuelAvailability.createMany({
          data: newAvailability.slice(i, i + CREATE_CHUNK),
        })
      ).count;
    }
  }
}
