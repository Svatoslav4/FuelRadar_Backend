import {
  IsDateString,
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  MaxLength,
  Min,
} from 'class-validator';

import { FuelType } from '@prisma/client';

export class CreateFuelPriceDto {
  @IsEnum(FuelType)
  fuelType: FuelType;

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  price: number;

  @IsString()
  @IsOptional()
  @Length(3, 3)
  currency?: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  source: string;

  @IsDateString()
  observedAt: string;

  @IsUUID()
  stationId: string;
}
