import { FuelType } from '@prisma/client';
import { normalizeRegion, parseUaAddress } from '../address.js';
import { extractJsonAssignment, parsePrice } from '../http.js';
import { parseKloAddress, parseKloMarkers, parseKloPrices } from './klo.adapter.js';
import { parseOkkoPrices, toOkkoStation } from './okko.adapter.js';
import { mapSocarFuels, toSocarStation } from './socar.adapter.js';
import { mapUpgFuels, parseUpgPage } from './upg.adapter.js';

// Fixtures are trimmed copies of real responses (November 2026).

describe('http helpers', () => {
  it.each([
    ['88,90 грн', 88.9],
    ['105,9грн', 105.9],
    ['61.90', 61.9],
    ['0.00', null],
    ['—', null],
  ])('parsePrice(%s) → %s', (raw, expected) => {
    expect(parsePrice(raw)).toBe(expected);
  });

  it('extractJsonAssignment handles brackets inside strings', () => {
    const html = '<script>var data = {"a":"x}]{","b":[1,2]};\nvar other = 1;</script>';
    expect(extractJsonAssignment(html, 'var data =')).toEqual({ a: 'x}]{', b: [1, 2] });
  });
});

describe('address helpers', () => {
  it.each([
    ['Рівненська', 'Рівненська область'],
    ['Одеська обл.', 'Одеська область'],
    ['Львiвська облсть', 'Львiвська область'],
    ['Київ', 'Київ'],
    ['', undefined],
  ])('normalizeRegion(%s) → %s', (raw, expected) => {
    expect(normalizeRegion(raw)).toBe(expected);
  });

  it('treats Kyiv as its own region', () => {
    expect(parseUaAddress('Київська обл., м. Київ, пр-т С.Бандери, 36').region).toBe('Київ');
  });

  it('falls back to the region for a station outside any locality', () => {
    expect(
      parseUaAddress('Рівненська  обл., Рокитнівський р-н, автодорога Київ-Ковель, 254 км').city,
    ).toBe('Рівненська область');
  });
});

describe('OKKO', () => {
  const fuelsPage = {
    data: {
      layout: [
        {
          componentName: 'Global_BulletsFuel',
          data: {
            bullets: {
              items: [
                { fuel_code: 'Pulls 100', price: '100.90' },
                { fuel_code: 'Pulls Diesel', price: '107.90' },
                { fuel_code: 'DP', price: '104.90' },
                { fuel_code: 'Pulls 95', price: '93.90' },
                { fuel_code: 'A-95', price: '90.90' },
                { fuel_code: 'SPBT', price: '64.90' },
                { fuel_code: 'AdBlue', price: '61.90' },
              ],
            },
          },
        },
      ],
    },
  };

  it('reads the network price list', () => {
    const prices = parseOkkoPrices(fuelsPage);
    expect(prices.get(FuelType.GASOLINE_95)).toBe(90.9);
    expect(prices.get(FuelType.LPG)).toBe(64.9);
    expect(prices.size).toBe(6); // AdBlue skipped
  });

  it('gives a station the network price for each fuel it sells', () => {
    const station = toOkkoStation(
      {
        id: 66291990,
        attributes: {
          Cod_AZK: 41063300,
          Adresa: 'пр. Орлика Пилипа, 23 А АЗК №65,',
          Typ_naselenogo_punktu: 'м.',
          Naselenyy_punkt: 'Дніпро',
          coordinates: { lat: 48.45, lng: 35.04 },
          fuel_type: [
            { attributes: { code: 'A95_EVRO' } },
            { attributes: { code: 'Gas' } },
            { attributes: { code: 'adblue' } },
          ],
        },
      },
      parseOkkoPrices(fuelsPage),
    );

    expect(station).toEqual({
      externalId: '41063300',
      name: 'OKKO, пр. Орлика Пилипа, 23 А',
      address: 'м. Дніпро, пр. Орлика Пилипа, 23 А',
      city: 'Дніпро',
      latitude: 48.45,
      longitude: 35.04,
      fuels: [
        { fuelType: FuelType.GASOLINE_95, price: 90.9, currency: 'UAH' },
        { fuelType: FuelType.LPG, price: 64.9, currency: 'UAH' },
      ],
    });
  });
});

describe('UPG', () => {
  it('maps fuels and keeps the cheapest per type', () => {
    expect(
      mapUpgFuels([
        { id: 2, Title: 'A-95', Price: '86.90' },
        { id: 9, Title: 'upg95', Price: '89.90' },
        { id: 5, Title: 'EURO DIESEL', Price: '99.90' },
        { id: 1, Title: 'upgDIESEL', Price: '102.90' },
        { id: 4, Title: 'Газ', Price: '61.90' },
        { id: 10, Title: 'AdBlue', Price: '51.90' },
      ]).map((f) => `${f.fuelType}=${f.price}`),
    ).toEqual([
      'GASOLINE_95=86.9',
      'GASOLINE_95_PLUS=89.9',
      'DIESEL=99.9',
      'DIESEL_PLUS=102.9',
      'LPG=61.9',
    ]);
  });

  it('parses stations embedded in the page and skips inactive ones', () => {
    const objmap = {
      countData: 2,
      data: [
        {
          id: 9,
          Active: true,
          Latitude: '49.85918000',
          Longitude: '23.97305000',
          FullName: 'АЗК №5 цілодобово',
          Address: 'м. Львів, вул. Шевченка, 200Б',
          Region: 'Львівська',
          FuelsAsArray: [{ id: 2, Title: 'A-95', Price: '86.90' }],
        },
        {
          id: 10,
          Active: false,
          Latitude: '50',
          Longitude: '30',
          FullName: 'АЗК №6',
          Address: 'м. Київ',
        },
      ],
    };
    const html = `<script>var objmap = ${JSON.stringify(objmap)};</script>`;

    expect(parseUpgPage(html)).toEqual([
      {
        externalId: '9',
        name: 'UPG №5',
        address: 'м. Львів, вул. Шевченка, 200Б',
        city: 'Львів',
        region: 'Львівська область',
        latitude: 49.85918,
        longitude: 23.97305,
        fuels: [{ fuelType: FuelType.GASOLINE_95, price: 86.9, currency: 'UAH' }],
      },
    ]);
  });
});

describe('SOCAR', () => {
  it('maps fuel names, including a Cyrillic "А"', () => {
    expect(
      mapSocarFuels([
        { name: 'NANO ДП', price: '106.00' },
        { name: 'Diesel Nano Extro', price: '109.00' },
        { name: 'NANO 95', price: '94.90' },
        { name: 'А 95', price: '91.90' },
        { name: 'LPG', price: '63.90' },
        { name: 'AdBlue', price: '55.00' },
      ]).map((f) => f.fuelType),
    ).toEqual([
      FuelType.DIESEL,
      FuelType.DIESEL_PLUS,
      FuelType.GASOLINE_95_PLUS,
      FuelType.GASOLINE_95,
      FuelType.LPG,
    ]);
  });

  it('builds a station from a JSON:API record', () => {
    expect(
      toSocarStation({
        id: '43',
        attributes: {
          title: 'SOCAR 01001',
          address: 'Одеська обл., м. Одеса, вул. Лиманна 28',
          marker: { lat: 46.54, lng: 30.73 },
          fuelPrices: [{ name: 'A 95', price: '91.90' }],
        },
      }),
    ).toMatchObject({
      externalId: '43',
      name: 'SOCAR 01001',
      city: 'Одеса',
      region: 'Одеська область',
    });
  });
});

describe('KLO', () => {
  const home = `
    <div class="general-price-item">
      <div class="general-price-item__title">F 100</div>
      <div class="general-price-item__value">99,90 грн</div>
    </div>
    <div class="general-price-item">
      <div class="general-price-item__title">Euro 95</div>
      <div class="general-price-item__value">88,90 грн</div>
    </div>
    <div class="general-price-item">
      <div class="general-price-item__title">А-95</div>
      <div class="general-price-item__value">84,40грн</div>
    </div>
    <div class="general-price-item">
      <div class="general-price-item__title">Ad Blue</div>
      <div class="general-price-item__value">52,59 грн</div>
    </div>
    <script>var mmm_maps = [{"map_id":1,"markers":[{"id":2,"lat":50.33,"lng":30.4,"icon":"x.png"}]}];
    </script>`;

  it('reads the price list, keeping the cheaper of two 95s', () => {
    expect(parseKloPrices(home)).toEqual([
      { fuelType: FuelType.GASOLINE_100, price: 99.9, currency: 'UAH' },
      { fuelType: FuelType.GASOLINE_95, price: 84.4, currency: 'UAH' },
    ]);
  });

  it('reads the map markers', () => {
    expect(parseKloMarkers(home)).toEqual([{ id: 2, lat: 50.33, lng: 30.4, icon: 'x.png' }]);
  });

  it.each([
    [
      '<li class="adresse"><strong>7-й км траси Київ-Одеса, Чабани, Украина, 07000</strong></li>',
      { city: 'Чабани', street: '7-й км траси Київ-Одеса', region: undefined },
    ],
    [
      '<li class="adresse"><strong>пгт, вулиця Вокзальна, 2, Глеваха, Київська обл.</strong></li>',
      { city: 'Глеваха', street: 'вулиця Вокзальна, 2', region: 'Київська область' },
    ],
  ])('parses the marker address %#', (html, expected) => {
    expect(parseKloAddress(html)).toMatchObject(expected);
  });
});
