import { FuelType } from '@prisma/client';
import { Type } from 'class-transformer';
import { IsDateString, IsEnum, IsInt, IsOptional, Max, Min } from 'class-validator';

export class QueryPriceHistoryDto {
  @IsOptional()
  @IsEnum(FuelType)
  fuelType?: FuelType;

  /** ISO date; defaults to 30 days ago. */
  @IsOptional()
  @IsDateString()
  from?: string;

  /** ISO date; defaults to now. */
  @IsOptional()
  @IsDateString()
  to?: string;

  /** The most recent `limit` records within the range are returned. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(5000)
  limit?: number = 1000;
}
