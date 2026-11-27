import { Module } from '@nestjs/common';
import { KloAdapter } from './adapters/klo.adapter.js';
import { OkkoAdapter } from './adapters/okko.adapter.js';
import { OsmAdapter } from './adapters/osm.adapter.js';
import { SocarAdapter } from './adapters/socar.adapter.js';
import { UpgAdapter } from './adapters/upg.adapter.js';
import { WogAdapter } from './adapters/wog.adapter.js';
import { FuelSourcesController } from './fuel-sources.controller.js';
import { FuelSyncScheduler } from './fuel-sync.scheduler.js';
import { FUEL_SOURCE_ADAPTERS, FuelSyncService } from './fuel-sync.service.js';
import type { FuelSourceAdapter } from './interfaces/fuel-source.adapter.js';

/**
 * Network adapters: each brings its own stations with prices.
 * To add a source: implement FuelSourceAdapter and add the class here.
 */
const NETWORK_ADAPTERS = [WogAdapter, OkkoAdapter, UpgAdapter, SocarAdapter, KloAdapter];

@Module({
  controllers: [FuelSourcesController],
  providers: [
    ...NETWORK_ADAPTERS,
    {
      // OpenStreetMap fills in every other network; it skips the ones above to avoid duplicates.
      provide: OsmAdapter,
      inject: NETWORK_ADAPTERS,
      useFactory: (...adapters: FuelSourceAdapter[]) =>
        new OsmAdapter(adapters.flatMap((a) => (a.network ? [a.network.slug] : []))),
    },
    {
      provide: FUEL_SOURCE_ADAPTERS,
      inject: [...NETWORK_ADAPTERS, OsmAdapter],
      useFactory: (...adapters: FuelSourceAdapter[]) => adapters,
    },
    FuelSyncService,
    FuelSyncScheduler,
  ],
  exports: [FuelSyncService],
})
export class FuelSourcesModule {}
