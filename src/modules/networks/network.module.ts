import { Module } from '@nestjs/common';
import { NetworksController } from './network.controller.js';
import { NetworksService } from './network.service.js';

@Module({
  controllers: [NetworksController],
  providers: [NetworksService],
  exports: [NetworksService],
})
export class NetworksModule {}