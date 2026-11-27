import { Injectable } from '@nestjs/common';
import { FuelType, StationStatus } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service.js';

interface FuelPriceStatRow {
  fuelType: FuelType;
  averagePrice: string;
  minPrice: string;
  maxPrice: string;
  stations: bigint;
}

@Injectable()
export class DashboardService {
  constructor(private readonly prisma: PrismaService) {}

  async getOverview() {
    const [totalStations, activeStations, totalNetworks, totalPrices, totalUsers] =
      await Promise.all([
        this.prisma.station.count(),
        this.prisma.station.count({ where: { status: StationStatus.ACTIVE } }),
        this.prisma.network.count(),
        this.prisma.fuelPrice.count(),
        this.prisma.user.count(),
      ]);

    return {
      statistics: {
        totalStations,
        activeStations,
        totalNetworks,
        totalPrices,
        totalUsers,
      },
      generatedAt: new Date(),
    };
  }

  /** Uses only the latest price of each fuel type at each active station. */
  async getFuelPriceStatistics() {
    const rows = await this.prisma.$queryRaw<FuelPriceStatRow[]>`
      WITH latest AS (
        SELECT DISTINCT ON (fp."stationId", fp."fuelType") fp."fuelType", fp."price"
        FROM "fuel_prices" fp
        JOIN "stations" s ON s."id" = fp."stationId"
        WHERE s."status" = 'ACTIVE'
        ORDER BY fp."stationId", fp."fuelType", fp."observedAt" DESC
      )
      SELECT "fuelType",
             ROUND(AVG("price"), 2)::text AS "averagePrice",
             MIN("price")::text          AS "minPrice",
             MAX("price")::text          AS "maxPrice",
             COUNT(*)                    AS "stations"
      FROM latest
      GROUP BY "fuelType"
    `;

    const byType = new Map(rows.map((row) => [row.fuelType, row]));

    const statistics = Object.values(FuelType).map((fuelType) => {
      const row = byType.get(fuelType);
      return {
        fuelType,
        averagePrice: row ? Number(row.averagePrice) : null,
        minPrice: row ? Number(row.minPrice) : null,
        maxPrice: row ? Number(row.maxPrice) : null,
        stations: row ? Number(row.stations) : 0,
      };
    });

    return { statistics, generatedAt: new Date() };
  }
}
