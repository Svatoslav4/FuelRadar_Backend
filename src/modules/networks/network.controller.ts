import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import { Auth } from '../auth/decorators/roles.decorator.js';
import { CreateNetworkDto } from './dto/create-network.dto.js';
import { UpdateNetworkDto } from './dto/update-network.dto.js';
import { NetworksService } from './network.service.js';

@ApiTags('Networks')
@Controller('networks')
export class NetworksController {
  constructor(private readonly networksService: NetworksService) {}

  @Post()
  @Auth(UserRole.ADMIN)
  @ApiOperation({ summary: 'Create a network (admin)' })
  create(@Body() dto: CreateNetworkDto) {
    return this.networksService.create(dto);
  }

  @Get()
  @ApiOperation({ summary: 'Get all networks' })
  findAll() {
    return this.networksService.findAll();
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get network by ID' })
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.networksService.findOne(id);
  }

  @Patch(':id')
  @Auth(UserRole.ADMIN)
  @ApiOperation({ summary: 'Update network (admin)' })
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateNetworkDto) {
    return this.networksService.update(id, dto);
  }

  @Delete(':id')
  @Auth(UserRole.ADMIN)
  @ApiOperation({ summary: 'Delete network (admin)' })
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.networksService.remove(id);
  }
}
