import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import { Auth } from '../auth/decorators/roles.decorator.js';
import { CreateFuelPriceDto } from './dto/create-fuel-price.dto.js';
import { QueryFuelPriceDto } from './dto/query-fuel-price.dto.js';
import { QueryPriceHistoryDto } from './dto/query-price-history.dto.js';
import { PricesService } from './prices.service.js';

@ApiTags('Prices')
@Controller('prices')
export class PricesController {
  constructor(private readonly pricesService: PricesService) {}

  @Post()
  @Auth(UserRole.ADMIN)
  @ApiOperation({ summary: 'Add a price record (admin)' })
  create(@Body() dto: CreateFuelPriceDto) {
    return this.pricesService.create(dto);
  }

  @Get()
  @ApiOperation({ summary: 'Price records, paginated and filterable' })
  findAll(@Query() query: QueryFuelPriceDto) {
    return this.pricesService.findAll(query);
  }

  @Get('station/:stationId/latest')
  @ApiOperation({ summary: 'Current price of every fuel type at a station' })
  getStationLatest(@Param('stationId', ParseUUIDPipe) stationId: string) {
    return this.pricesService.getStationLatest(stationId);
  }

  @Get('station/:stationId/history')
  @ApiOperation({
    summary: 'Price history of a station (last 30 days by default; filter by fuelType, from, to)',
  })
  getStationHistory(
    @Param('stationId', ParseUUIDPipe) stationId: string,
    @Query() query: QueryPriceHistoryDto,
  ) {
    return this.pricesService.getStationHistory(stationId, query);
  }
}
