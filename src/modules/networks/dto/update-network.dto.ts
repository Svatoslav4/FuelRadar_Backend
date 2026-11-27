import { PartialType } from '@nestjs/swagger';
import { CreateNetworkDto } from './create-network.dto.js';

export class UpdateNetworkDto extends PartialType(CreateNetworkDto) {}