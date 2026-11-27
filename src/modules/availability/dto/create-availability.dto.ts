import { AvailabilityStatus, FuelType } from '@prisma/client';
import { IsDateString, IsEnum, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

export class CreateAvailabilityDto {
  @IsUUID()
  stationId: string;

  @IsEnum(FuelType)
  fuelType: FuelType;

  @IsEnum(AvailabilityStatus)
  status: AvailabilityStatus;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  source?: string;

  /** Defaults to now. */
  @IsOptional()
  @IsDateString()
  observedAt?: string;
}
