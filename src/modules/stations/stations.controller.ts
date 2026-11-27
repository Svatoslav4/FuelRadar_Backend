import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import { Auth } from '../auth/decorators/roles.decorator.js';
import { CreateStationDto } from './dto/create-station.dto.js';
import { QueryStationsDto } from './dto/query-stations.dto.js';
import { UpdateStationDto } from './dto/update-station.dto.js';
import { StationsService } from './stations.service.js';

@ApiTags('Stations')
@Controller('stations')
export class StationsController {
  constructor(private readonly stationsService: StationsService) {}

  @Post()
  @Auth(UserRole.ADMIN)
  @ApiOperation({ summary: 'Create a station (admin)' })
  create(@Body() dto: CreateStationDto) {
    return this.stationsService.create(dto);
  }

  @Get()
  @ApiOperation({
    summary: 'List stations; pass lat & lng (and radiusKm) to get nearby ones sorted by distance',
  })
  findAll(@Query() query: QueryStationsDto) {
    return this.stationsService.findAll(query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get station by ID with recent prices and current availability' })
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.stationsService.findOne(id);
  }

  @Patch(':id')
  @Auth(UserRole.ADMIN)
  @ApiOperation({ summary: 'Update station (admin)' })
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateStationDto) {
    return this.stationsService.update(id, dto);
  }

  @Delete(':id')
  @Auth(UserRole.ADMIN)
  @ApiOperation({ summary: 'Delete station (admin)' })
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.stationsService.remove(id);
  }
}
