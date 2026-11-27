import {Injectable,NotFoundException,ConflictException,} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import { CreateFavoriteDto } from './dto/create-favorite.dto.js';

@Injectable()
export class FavoritesService {
  constructor(
    private readonly prisma: PrismaService,
  ) {}

  async create(userId: string, dto: CreateFavoriteDto) {
    const station = await this.prisma.station.findUnique({
      where: {
        id: dto.stationId,
      },
    });

    if (!station) {
      throw new NotFoundException('АЗС не знайдено');
    }

    const existingFavorite = await this.prisma.favorite.findUnique({
      where: {
        userId_stationId: {
          userId,
          stationId: dto.stationId,
        },
      },
    });

    if (existingFavorite) {
      throw new ConflictException(
        'Ця АЗС вже є в обраному',
      );
    }

    return this.prisma.favorite.create({
      data: {
        userId,
        stationId: dto.stationId,
      },
      include: {
        station: {
          include: {
            network: true,
          },
        },
      },
    });
  }

  async findAll(userId: string) {
    return this.prisma.favorite.findMany({
      where: {
        userId,
      },
      include: {
        station: {
          include: {
            network: true,
            // The current price of every fuel type (not just the N newest rows, which could all
            // be the same fuel and hide the others).
            prices: {
              distinct: ['fuelType'],
              orderBy: [{ fuelType: 'asc' }, { observedAt: 'desc' }],
            },
          },
        },
      },
      orderBy: {
        createdAt: 'desc',
      },
    });
  }

  async remove(userId: string, stationId: string) {
    const favorite = await this.prisma.favorite.findUnique({
      where: {
        userId_stationId: {
          userId,
          stationId,
        },
      },
    });

    if (!favorite) {
      throw new NotFoundException(
        'АЗС не знайдено в обраному',
      );
    }

    await this.prisma.favorite.delete({
      where: {
        userId_stationId: {
          userId,
          stationId,
        },
      },
    });

    return {
      message: 'АЗС успішно видалено з обраного',
    };
  }
}
