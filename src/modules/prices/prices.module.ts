import { Module } from '@nestjs/common';
import { PricesService } from './prices.service.js';
import { PricesController } from './prices.controller.js';

@Module({
  controllers: [PricesController],
  providers: [PricesService],
})
export class PricesModule {}
