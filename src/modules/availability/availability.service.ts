import { Injectable, NotFoundException } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service.js';
import type { AuthUser } from '../auth/types/jwt.types.js';
import { CreateAvailabilityDto } from './dto/create-availability.dto.js';
import { QueryAvailabilityDto } from './dto/query-availability.dto.js';

@Injectable()
export class AvailabilityService {
  constructor(private readonly prisma: PrismaService) {}

  private async ensureStationExists(stationId: string) {
    const station = await this.prisma.station.findUnique({ where: { id: stationId } });

    if (!station) {
      throw new NotFoundException('Station not found');
    }

    return station;
  }

  async create(dto: CreateAvailabilityDto, user: AuthUser) {
    await this.ensureStationExists(dto.stationId);

    // Admins may name the source (e.g. an integration); user reports are always tagged as such.
    const source =
      user.role === UserRole.ADMIN && dto.source ? dto.source : `user:${user.userId}`;

    return this.prisma.fuelAvailability.create({
      data: {
        stationId: dto.stationId,
        fuelType: dto.fuelType,
        status: dto.status,
        source,
        observedAt: dto.observedAt ? new Date(dto.observedAt) : undefined,
      },
      include: {
        station: { include: { network: true } },
      },
    });
  }

  findAll(query: QueryAvailabilityDto) {
    return this.prisma.fuelAvailability.findMany({
      where: {
        stationId: query.stationId,
        fuelType: query.fuelType,
        status: query.status,
      },
      include: {
        station: { include: { network: true } },
      },
      orderBy: { observedAt: 'desc' },
      take: 100,
    });
  }

  async findByStation(stationId: string) {
    await this.ensureStationExists(stationId);

    return this.prisma.fuelAvailability.findMany({
      where: { stationId },
      orderBy: { observedAt: 'desc' },
      take: 100,
    });
  }

  /** Latest record per fuel type. */
  async findCurrentByStation(stationId: string) {
    await this.ensureStationExists(stationId);

    return this.prisma.fuelAvailability.findMany({
      where: { stationId },
      distinct: ['fuelType'],
      orderBy: [{ fuelType: 'asc' }, { observedAt: 'desc' }],
    });
  }
}
