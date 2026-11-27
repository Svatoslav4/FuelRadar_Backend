import { ConflictException,Injectable,NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service.js';
import { CreateNetworkDto } from './dto/create-network.dto.js';
import { UpdateNetworkDto } from './dto/update-network.dto.js';

@Injectable()
export class NetworksService {
  constructor(private readonly prisma: PrismaService) {}

  async create(dto: CreateNetworkDto) {
    const existingNetwork = await this.prisma.network.findFirst({
      where: {
        OR: [
          { name: dto.name },
          { slug: dto.slug },
        ],
      },
    });

    if (existingNetwork) {
      throw new ConflictException(
        'Network with this name or slug already exists',
      );
    }

    return this.prisma.network.create({
      data: {
        name: dto.name,
        slug: dto.slug,
        logoUrl: dto.logoUrl,
      },
    });
  }

  async findAll() {
    return this.prisma.network.findMany({
      include: {
        _count: {
          select: {
            stations: true,
          },
        },
      },
      orderBy: {
        name: 'asc',
      },
    });
  }

  async findOne(id: string) {
    const network = await this.prisma.network.findUnique({
      where: { id },
      include: {
        stations: true,
        _count: {
          select: {
            stations: true,
          },
        },
      },
    });

    if (!network) {
      throw new NotFoundException('Network not found');
    }

    return network;
  }

  async update(id: string, dto: UpdateNetworkDto) {
    await this.findOne(id);

    if (dto.name || dto.slug) {
      const existingNetwork = await this.prisma.network.findFirst({
        where: {
          AND: [
            { id: { not: id } },
            {
              OR: [
                ...(dto.name ? [{ name: dto.name }] : []),
                ...(dto.slug ? [{ slug: dto.slug }] : []),
              ],
            },
          ],
        },
      });

      if (existingNetwork) {
        throw new ConflictException(
          'Network with this name or slug already exists',
        );
      }
    }

    return this.prisma.network.update({
      where: { id },
      data: dto,
    });
  }

  async remove(id: string) {
    const network = await this.findOne(id);

    if (network._count.stations > 0) {
      throw new ConflictException(
        'Cannot delete a network that has stations',
      );
    }

    await this.prisma.network.delete({
      where: { id },
    });

    return {
      message: 'Network deleted successfully',
    };
  }
}