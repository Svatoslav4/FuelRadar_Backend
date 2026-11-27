import {IsNotEmpty,IsOptional,IsString,IsUrl,MaxLength,} from 'class-validator';

export class CreateNetworkDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  slug: string;

  @IsOptional()
  @IsUrl()
  logoUrl?: string;
}