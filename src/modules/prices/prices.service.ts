import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { toPage } from '../../common/pagination.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import { CreateFuelPriceDto } from './dto/create-fuel-price.dto.js';
import { QueryFuelPriceDto } from './dto/query-fuel-price.dto.js';
import { QueryPriceHistoryDto } from './dto/query-price-history.dto.js';

const HISTORY_DEFAULT_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

@Injectable()
export class PricesService {
  constructor(private readonly prisma: PrismaService) {}

  private async findStationOrThrow(stationId: string) {
    const station = await this.prisma.station.findUnique({
      where: { id: stationId },
      include: { network: true },
    });

    if (!station) {
      throw new NotFoundException('Station not found');
    }

    return station;
  }

  async create(dto: CreateFuelPriceDto) {
    await this.findStationOrThrow(dto.stationId);

    return this.prisma.fuelPrice.create({
      data: {
        fuelType: dto.fuelType,
        price: dto.price,
        currency: dto.currency ?? 'UAH',
        source: dto.source,
        observedAt: new Date(dto.observedAt),
        stationId: dto.stationId,
      },
      include: {
        station: { include: { network: true } },
      },
    });
  }

  async findAll(query: QueryFuelPriceDto) {
    const { fuelType, stationId, networkId, city, page = 1, limit = 20 } = query;

    const where: Prisma.FuelPriceWhereInput = {
      fuelType,
      stationId,
      station:
        networkId || city
          ? {
              networkId,
              city: city ? { contains: city, mode: 'insensitive' } : undefined,
            }
          : undefined,
    };

    const [prices, total] = await Promise.all([
      this.prisma.fuelPrice.findMany({
        where,
        include: {
          station: { include: { network: true } },
        },
        orderBy: { observedAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.fuelPrice.count({ where }),
    ]);

    return toPage(prices, total, page, limit);
  }

  async getStationLatest(stationId: string) {
    const station = await this.findStationOrThrow(stationId);

    const prices = await this.prisma.fuelPrice.findMany({
      where: { stationId },
      distinct: ['fuelType'],
      orderBy: [{ fuelType: 'asc' }, { observedAt: 'desc' }],
    });

    return { station, prices };
  }

  async getStationHistory(stationId: string, query: QueryPriceHistoryDto) {
    const station = await this.findStationOrThrow(stationId);

    const to = query.to ? new Date(query.to) : new Date();
    const from = query.from ? new Date(query.from) : new Date(to.getTime() - HISTORY_DEFAULT_MS);
    if (from > to) {
      throw new BadRequestException('"from" must be before "to"');
    }

    const where: Prisma.FuelPriceWhereInput = {
      stationId,
      fuelType: query.fuelType,
      observedAt: { gte: from, lte: to },
    };

    // Newest first so `limit` keeps the most recent records, then flipped to chronological order.
    const [latest, total] = await Promise.all([
      this.prisma.fuelPrice.findMany({
        where,
        orderBy: { observedAt: 'desc' },
        take: query.limit ?? 1000,
      }),
      this.prisma.fuelPrice.count({ where }),
    ]);

    return {
      station,
      from,
      to,
      total,
      truncated: total > latest.length,
      history: latest.reverse(),
    };
  }
}
