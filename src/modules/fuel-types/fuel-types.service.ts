import {Injectable,NotFoundException,} from '@nestjs/common';
import { FuelType } from '@prisma/client';

@Injectable()
export class FuelTypesService {
  private readonly fuelTypes = [
    {
      code: FuelType.GASOLINE_92,
      name: 'А-92',
      description: 'Бензин А-92',
    },
    {
      code: FuelType.GASOLINE_95,
      name: 'А-95',
      description: 'Бензин А-95',
    },
    {
      code: FuelType.GASOLINE_95_PLUS,
      name: 'А-95+',
      description: 'Преміальний бензин А-95',
    },
    {
      code: FuelType.GASOLINE_98,
      name: 'А-98',
      description: 'Бензин А-98',
    },
    {
      code: FuelType.GASOLINE_100,
      name: 'А-100',
      description: 'Преміальний бензин А-100',
    },
    {
      code: FuelType.DIESEL,
      name: 'Дизель',
      description: 'Дизельне пальне',
    },
    {
      code: FuelType.DIESEL_PLUS,
      name: 'Дизель+',
      description: 'Преміальне дизельне пальне',
    },
    {
      code: FuelType.LPG,
      name: 'Газ',
      description: 'Автомобільний скраплений газ LPG',
    },
  ];

  findAll() {
    return this.fuelTypes;
  }

  findOne(code: FuelType) {
    const fuelType = this.fuelTypes.find(
      (item) => item.code === code,
    );

    if (!fuelType) {
      throw new NotFoundException('Fuel type not found');
    }

    return fuelType;
  }
}