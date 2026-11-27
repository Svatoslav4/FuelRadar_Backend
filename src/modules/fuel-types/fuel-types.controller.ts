import { Controller, Get, Param, ParseEnumPipe } from '@nestjs/common';
import { ApiOperation,ApiTags } from '@nestjs/swagger';
import { FuelType } from '@prisma/client';
import { FuelTypesService } from './fuel-types.service.js';

@ApiTags('Fuel Types')
@Controller('fuel-types')
export class FuelTypesController {
  constructor(
    private readonly fuelTypesService: FuelTypesService,
  ) {}

  @Get()
  @ApiOperation({
    summary: 'Get all fuel types',
  })
  findAll() {
    return this.fuelTypesService.findAll();
  }

  @Get(':code')
  @ApiOperation({
    summary: 'Get fuel type by code',
  })
  findOne(@Param('code', new ParseEnumPipe(FuelType)) code: FuelType) {
    return this.fuelTypesService.findOne(code);
  }
}