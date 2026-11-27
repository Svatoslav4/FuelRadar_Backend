import { FuelType } from '@prisma/client';
import { mapWogFuel, mapWogFuels, parseWogAddress, toExternalStation } from './wog.adapter.js';

describe('mapWogFuel', () => {
  it.each([
    [{ name: '95', brand: 'Євро5-Е10' }, FuelType.GASOLINE_95],
    [{ name: '95', brand: 'Mustang Євро5-Е10' }, FuelType.GASOLINE_95_PLUS],
    [{ name: '100', brand: 'Mustang Євро5-Е0' }, FuelType.GASOLINE_100],
    [{ name: 'ДП', brand: 'Євро5' }, FuelType.DIESEL],
    [{ name: 'ДП', brand: 'Mustang+' }, FuelType.DIESEL_PLUS],
    [{ name: 'ГАЗ' }, FuelType.LPG],
    [{ name: 'AdBlue' }, null],
  ])('%o → %s', (fuel, expected) => {
    expect(mapWogFuel(fuel)).toBe(expected);
  });
});

describe('mapWogFuels', () => {
  it('converts kopecks to UAH and drops non-fuel products', () => {
    expect(
      mapWogFuels([
        { id: 2, name: '95', brand: 'Євро5-Е10', price: 9090 },
        { id: 13, name: 'AdBlue', price: 6290 },
        { id: 11, name: 'ГАЗ', price: 0 },
      ]),
    ).toEqual([{ fuelType: FuelType.GASOLINE_95, price: 90.9, currency: 'UAH' }]);
  });
});

describe('parseWogAddress', () => {
  it('region, city and street', () => {
    expect(
      parseWogAddress('Сумська область, м.Суми, Ковпаківський район, проспект Перемоги, 32/1', 'Суми'),
    ).toEqual({
      address: 'Сумська область, м.Суми, Ковпаківський район, проспект Перемоги, 32/1',
      city: 'Суми',
      region: 'Сумська область',
      street: 'проспект Перемоги, 32/1',
    });
  });

  it('district before the locality and no city hint', () => {
    const parsed = parseWogAddress(
      'Київська область,Фастівський район, м.Боярка, вул.Соборності, буд.47-А',
    );
    expect(parsed.city).toBe('Боярка');
    expect(parsed.region).toBe('Київська область');
    expect(parsed.street).toBe('вул.Соборності, буд.47-А');
  });

  it('Kyiv with the district glued to the city', () => {
    const parsed = parseWogAddress('Україна, м.Київ Голосіївський р-н, вул. Кільцева дорога, 9');
    expect(parsed.address).toBe('м.Київ Голосіївський р-н, вул. Кільцева дорога, 9');
    expect(parsed.city).toBe('Київ');
    expect(parsed.region).toBe('Київ');
    expect(parsed.street).toBe('вул. Кільцева дорога, 9');
  });

  it('village without a street', () => {
    const parsed = parseWogAddress('Житомирська обл., Житомирський р-н, с.Левків');
    expect(parsed.city).toBe('Левків');
    expect(parsed.street).toBeUndefined();
  });
});

describe('toExternalStation', () => {
  it('builds a station name from the street', () => {
    const station = toExternalStation(
      {
        id: 806,
        name: 'Сумська область, м.Суми, Ковпаківський район, проспект Перемоги, 32/1',
        city: 'Суми',
        coordinates: { latitude: 50.946202, longitude: 34.776657 },
      },
      [],
    );
    expect(station).toMatchObject({
      externalId: '806',
      name: 'WOG, проспект Перемоги, 32/1',
      latitude: 50.946202,
      longitude: 34.776657,
    });
  });
});

describe('parseWogAddress region typos', () => {
  it.each([
    'Закарпатська облесть, Ужгородський район, село Розівка, вул.Свободи, 49',
    'Львiвська облсть, м.Львів, Сихівський р-н, вул.Стуса В., буд.57 а',
  ])('%s', (raw) => {
    const parsed = parseWogAddress(raw);
    expect(parsed.region).toMatch(/обл/);
    expect(parsed.street).not.toMatch(/обл/);
  });
});
