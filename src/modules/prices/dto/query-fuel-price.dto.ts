import { FuelType } from '@prisma/client';
import { Type } from 'class-transformer';
import { IsEnum, IsInt, IsOptional, IsString, IsUUID, Max, Min } from 'class-validator';

export class QueryFuelPriceDto {
  @IsEnum(FuelType)
  @IsOptional()
  fuelType?: FuelType;

  @IsUUID()
  @IsOptional()
  stationId?: string;

  @IsUUID()
  @IsOptional()
  networkId?: string;

  @IsString()
  @IsOptional()
  city?: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @IsOptional()
  page?: number = 1;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  @IsOptional()
  limit?: number = 20;
}
