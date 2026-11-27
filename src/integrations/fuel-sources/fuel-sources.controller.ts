import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Max, Min } from 'class-validator';
import { Auth } from '../../modules/auth/decorators/roles.decorator.js';
import { FuelSyncService } from './fuel-sync.service.js';

class QuerySyncRunsDto {
  @IsOptional()
  @IsString()
  source?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 20;
}

@ApiTags('Integrations')
@Controller('integrations/fuel-sources')
@Auth(UserRole.ADMIN)
export class FuelSourcesController {
  constructor(private readonly sync: FuelSyncService) {}

  @Get()
  @ApiOperation({ summary: 'Registered fuel sources with their last sync (admin)' })
  list() {
    return this.sync.listSources();
  }

  @Get('runs')
  @ApiOperation({ summary: 'Sync run history (admin)' })
  runs(@Query() query: QuerySyncRunsDto) {
    return this.sync.listRuns(query.source, query.limit);
  }

  @Get('runs/:id')
  @ApiOperation({ summary: 'One sync run, e.g. to poll a run started manually (admin)' })
  run(@Param('id', ParseUUIDPipe) id: string) {
    return this.sync.getRun(id);
  }

  @Post(':source/sync')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({ summary: 'Start a sync now; returns the RUNNING run to poll (admin)' })
  start(@Param('source') source: string) {
    return this.sync.start(source);
  }
}
