import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Auth } from '../auth/decorators/roles.decorator.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { AuthUser } from '../auth/types/jwt.types.js';
import { AvailabilityService } from './availability.service.js';
import { CreateAvailabilityDto } from './dto/create-availability.dto.js';
import { QueryAvailabilityDto } from './dto/query-availability.dto.js';

@ApiTags('Availability')
@Controller('availability')
export class AvailabilityController {
  constructor(private readonly availabilityService: AvailabilityService) {}

  @Post()
  @Auth()
  @Throttle({ default: { limit: 20, ttl: 60_000 } }) // keeps one account from flooding reports
  @ApiOperation({ summary: 'Report fuel availability at a station (any signed-in user)' })
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateAvailabilityDto) {
    return this.availabilityService.create(dto, user);
  }

  @Get()
  @ApiOperation({ summary: 'Get fuel availability records (latest 100)' })
  findAll(@Query() query: QueryAvailabilityDto) {
    return this.availabilityService.findAll(query);
  }

  @Get('station/:stationId/current')
  @ApiOperation({ summary: 'Current availability of every fuel type at a station' })
  findCurrentByStation(@Param('stationId', ParseUUIDPipe) stationId: string) {
    return this.availabilityService.findCurrentByStation(stationId);
  }

  @Get('station/:stationId')
  @ApiOperation({ summary: 'Availability history for a station' })
  findByStation(@Param('stationId', ParseUUIDPipe) stationId: string) {
    return this.availabilityService.findByStation(stationId);
  }
}
