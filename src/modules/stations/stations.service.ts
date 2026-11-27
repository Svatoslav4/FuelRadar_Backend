import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, type FuelType } from '@prisma/client';
import { toPage } from '../../common/pagination.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { CreateStationDto } from './dto/create-station.dto.js';
import { QueryStationsDto } from './dto/query-stations.dto.js';
import { UpdateStationDto } from './dto/update-station.dto.js';

export interface LatestPriceRow {
  stationId: string;
  fuelType: FuelType;
  price: Prisma.Decimal;
  currency: string;
  observedAt: Date;
}

const EARTH_RADIUS_KM = 6371;
const KM_PER_DEGREE_LAT = 111.32;

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(a));
}

@Injectable()
export class StationsService {
  constructor(private readonly prisma: PrismaService) {}

  private async ensureNetworkExists(networkId: string) {
    const network = await this.prisma.network.findUnique({ where: { id: networkId } });

    if (!network) {
      throw new NotFoundException('Network not found');
    }
  }

  async create(dto: CreateStationDto) {
    await this.ensureNetworkExists(dto.networkId);

    return this.prisma.station.create({
      data: dto,
      include: { network: true },
    });
  }

  async findAll(query: QueryStationsDto) {
    const {
      city,
      networkId,
      status,
      search,
      lat,
      lng,
      radiusKm = 10,
      page = 1,
      limit = 50,
    } = query;
    const nearby = lat !== undefined && lng !== undefined;

    const where: Prisma.StationWhereInput = {
      city: city ? { contains: city, mode: 'insensitive' } : undefined,
      networkId,
      status,
      OR: search
        ? [
            { name: { contains: search, mode: 'insensitive' } },
            { address: { contains: search, mode: 'insensitive' } },
          ]
        : undefined,
    };

    if (nearby) {
      // Cheap bounding-box prefilter (uses the lat/lng index), exact distance below.
      const dLat = radiusKm / KM_PER_DEGREE_LAT;
      const dLng = radiusKm / (KM_PER_DEGREE_LAT * Math.max(Math.cos((lat * Math.PI) / 180), 0.01));
      where.latitude = { gte: lat - dLat, lte: lat + dLat };
      where.longitude = { gte: lng - dLng, lte: lng + dLng };
    }

    if (!nearby) {
      const [stations, total] = await Promise.all([
        this.prisma.station.findMany({
          where,
          include: { network: true },
          orderBy: [{ name: 'asc' }, { id: 'asc' }],
          skip: (page - 1) * limit,
          take: limit,
        }),
        this.prisma.station.count({ where }),
      ]);
      return toPage(await this.withLatestPrices(stations), total, page, limit);
    }

    // Distance is computed in memory, so the box is loaded whole and paginated after sorting.
    // The box is at most 400 km wide, which keeps this to a few thousand rows.
    const inBox = await this.prisma.station.findMany({ where, include: { network: true } });

    const sorted = inBox
      .map((station) => ({
        ...station,
        distanceKm:
          Math.round(
            haversineKm(lat, lng, Number(station.latitude), Number(station.longitude)) * 100,
          ) / 100,
      }))
      .filter((station) => station.distanceKm <= radiusKm)
      .sort((a, b) => a.distanceKm - b.distanceKm);

    const pageItems = sorted.slice((page - 1) * limit, page * limit);
    return toPage(await this.withLatestPrices(pageItems), sorted.length, page, limit);
  }

  /**
   * Attaches the current price of every fuel type to each station, in one query.
   * DISTINCT ON uses the (stationId, fuelType, observedAt) index instead of loading the whole
   * price history, which a nested Prisma `distinct` would do.
   */
  private async withLatestPrices<T extends { id: string }>(stations: T[]) {
    if (!stations.length) return [];

    const rows = await this.prisma.$queryRaw<LatestPriceRow[]>`
      SELECT DISTINCT ON ("stationId", "fuelType") "stationId", "fuelType", "price", "currency", "observedAt"
      FROM "fuel_prices"
      WHERE "stationId" IN (${Prisma.join(stations.map((s) => s.id))})
      ORDER BY "stationId", "fuelType", "observedAt" DESC`;

    const byStation = new Map<string, Omit<LatestPriceRow, 'stationId'>[]>();
    for (const { stationId, ...price } of rows) {
      const list = byStation.get(stationId) ?? [];
      list.push(price);
      byStation.set(stationId, list);
    }

    return stations.map((station) => ({ ...station, prices: byStation.get(station.id) ?? [] }));
  }

  async findOne(id: string) {
    const station = await this.prisma.station.findUnique({
      where: { id },
      include: {
        network: true,
        prices: {
          distinct: ['fuelType'],
          orderBy: [{ fuelType: 'asc' }, { observedAt: 'desc' }],
        },
        availabilities: {
          distinct: ['fuelType'],
          orderBy: [{ fuelType: 'asc' }, { observedAt: 'desc' }],
        },
      },
    });

    if (!station) {
      throw new NotFoundException('Station not found');
    }

    return station;
  }

  private async ensureStationExists(id: string) {
    const station = await this.prisma.station.findUnique({ where: { id }, select: { id: true } });

    if (!station) {
      throw new NotFoundException('Station not found');
    }
  }

  async update(id: string, dto: UpdateStationDto) {
    await this.ensureStationExists(id);

    if (dto.networkId) {
      await this.ensureNetworkExists(dto.networkId);
    }

    return this.prisma.station.update({
      where: { id },
      data: dto,
      include: { network: true },
    });
  }

  async remove(id: string) {
    await this.ensureStationExists(id);

    await this.prisma.station.delete({ where: { id } });

    return { message: 'Station deleted successfully' };
  }
}
