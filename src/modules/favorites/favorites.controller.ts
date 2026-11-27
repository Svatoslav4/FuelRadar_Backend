import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Auth } from '../auth/decorators/roles.decorator.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import type { AuthUser } from '../auth/types/jwt.types.js';
import { CreateFavoriteDto } from './dto/create-favorite.dto.js';
import { FavoritesService } from './favorites.service.js';

@ApiTags('Favorites')
@Controller('favorites')
@Auth()
export class FavoritesController {
  constructor(private readonly favoritesService: FavoritesService) {}

  @Post()
  @ApiOperation({ summary: 'Add a station to favorites' })
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateFavoriteDto) {
    return this.favoritesService.create(user.userId, dto);
  }

  @Get()
  @ApiOperation({ summary: 'List favorite stations with recent prices' })
  findAll(@CurrentUser() user: AuthUser) {
    return this.favoritesService.findAll(user.userId);
  }

  @Delete(':stationId')
  @ApiOperation({ summary: 'Remove a station from favorites' })
  remove(@CurrentUser() user: AuthUser, @Param('stationId', ParseUUIDPipe) stationId: string) {
    return this.favoritesService.remove(user.userId, stationId);
  }
}
