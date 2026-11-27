import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SchedulerRegistry } from '@nestjs/schedule';
import { FuelSyncService } from './fuel-sync.service.js';

const INTERVAL_NAME = 'fuel-sources-sync';

@Injectable()
export class FuelSyncScheduler implements OnApplicationBootstrap {
  private readonly logger = new Logger(FuelSyncScheduler.name);

  constructor(
    private readonly config: ConfigService,
    private readonly registry: SchedulerRegistry,
    private readonly sync: FuelSyncService,
  ) {}

  onApplicationBootstrap() {
    if (this.config.get('FUEL_SYNC_ENABLED', 'true') === 'false') {
      this.logger.log('Scheduled fuel sync is disabled (FUEL_SYNC_ENABLED=false)');
      return;
    }

    const minutes = Math.max(
      Number(this.config.get('FUEL_SYNC_INTERVAL_MINUTES', '180')) || 180,
      15,
    );
    const interval = setInterval(() => void this.runAll(), minutes * 60_000);
    this.registry.addInterval(INTERVAL_NAME, interval);
    this.logger.log(`Fuel sync every ${minutes} min for: ${this.sync.sources.join(', ')}`);

    if (this.config.get('FUEL_SYNC_ON_STARTUP', 'false') === 'true') {
      setTimeout(() => void this.runAll(), 5_000);
    }
  }

  private async runAll() {
    for (const source of this.sync.sources) {
      try {
        const minMinutes = this.sync.minSyncIntervalMinutes(source);
        if (minMinutes) {
          const last = await this.sync.lastSuccessAt(source);
          if (last && Date.now() - last.getTime() < minMinutes * 60_000) continue;
        }
        await this.sync.runAndWait(source);
      } catch (error) {
        this.logger.error(`Scheduled sync for "${source}" failed: ${(error as Error).message}`);
      }
    }
  }
}
