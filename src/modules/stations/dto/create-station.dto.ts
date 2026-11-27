import {
  IsEnum,
  IsLatitude,
  IsLongitude,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';

import { StationStatus } from '@prisma/client';

export class CreateStationDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  address: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  city: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  region?: string;

  @IsLatitude()
  latitude: string;

  @IsLongitude()
  longitude: string;

  @IsUUID()
  networkId: string;

  @IsOptional()
  @IsEnum(StationStatus)
  status?: StationStatus;
}
