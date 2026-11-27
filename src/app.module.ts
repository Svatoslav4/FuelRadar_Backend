import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { PrismaExceptionFilter } from './common/prisma-exception.filter.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { StationsModule } from './modules/stations/stations.module.js';
import { NetworksModule } from './modules/networks/network.module.js';
import { FuelTypesModule } from './modules/fuel-types/fuel-types.module.js';
import { PricesModule } from './modules/prices/prices.module.js';
import { AvailabilityModule } from './modules/availability/availability.module.js';
import { FavoritesModule } from './modules/favorites/favorites.module.js';
import { DashboardModule } from './modules/dashboard/dashboard.module.js';
import { FuelSourcesModule } from './integrations/fuel-sources/fuel-sources.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
    }),
    ScheduleModule.forRoot(),
    // Per client IP. Stricter limits sit on the auth and availability endpoints via @Throttle.
    ThrottlerModule.forRoot([{ name: 'default', ttl: 60_000, limit: 120 }]),
    PrismaModule,
    AuthModule,
    StationsModule,
    NetworksModule,
    FuelTypesModule,
    PricesModule,
    AvailabilityModule,
    FavoritesModule,
    DashboardModule,
    FuelSourcesModule,
  ],
  providers: [
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_FILTER, useClass: PrismaExceptionFilter },
  ],
})
export class AppModule {}
