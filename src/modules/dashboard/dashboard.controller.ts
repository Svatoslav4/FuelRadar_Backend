import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';

import { DashboardService } from './dashboard.service.js';

@ApiTags('Dashboard')
@Controller('dashboard')
export class DashboardController {
  constructor(
    private readonly dashboardService: DashboardService,
  ) {}

  @Get('overview')
  @ApiOperation({
    summary: 'Get dashboard statistics',
  })
  getOverview() {
    return this.dashboardService.getOverview();
  }

  @Get('fuel-prices')
  @ApiOperation({
    summary: 'Average / min / max of the current price per fuel type across stations',
  })
  getFuelPriceStatistics() {
    return this.dashboardService.getFuelPriceStatistics();
  }
}