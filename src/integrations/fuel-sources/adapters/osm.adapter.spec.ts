import {
  buildOsmStations,
  OTHER_NETWORK,
  resolveOsmNetwork,
  slugify,
  toOsmPlace,
  type OsmElement,
} from './osm.adapter.js';

describe('slugify', () => {
  it.each([
    ['БРСМ-Нафта', 'brsm-nafta'],
    ['Маршал', 'marshal'],
    ['Avantage 7', 'avantage-7'],
    ['«Б-Сеть»', 'b-set'],
  ])('%s → %s', (value, expected) => {
    expect(slugify(value)).toBe(expected);
  });
});

describe('resolveOsmNetwork', () => {
  it.each([
    [{ brand: 'БРСМ-Нафта', name: 'БРСМ' }, 'brsm'],
    [{ name: 'ОККО' }, 'okko'], // no brand tag, but a known name
    [{ brand: 'Авіас Плюс' }, 'avias'],
    [{ brand: 'TurbOil' }, 'turboil'], // unknown brand gets its own slug
    [{ name: 'АЗС' }, null], // generic name
    [{ name: 'Заправка у Петра' }, null], // free-form names never create networks
    [{}, null],
  ])('%o → %s', (tags, slug) => {
    expect(resolveOsmNetwork(tags)?.slug ?? null).toBe(slug);
  });
});

describe('toOsmPlace', () => {
  it('takes the region from the KATOTTH code', () => {
    expect(
      toOsmPlace({
        type: 'node',
        id: 1,
        lat: 49.84,
        lon: 24.03,
        tags: { name: 'Львів', katotth: 'UA46060250010015970' },
      }),
    ).toEqual({ name: 'Львів', region: 'Львівська область', lat: 49.84, lon: 24.03 });
  });
});

describe('buildOsmStations', () => {
  const places = [
    { name: 'Львів', region: 'Львівська область', lat: 49.84, lon: 24.03 },
    { name: 'Київ', region: 'Київ', lat: 50.45, lon: 30.52 },
  ];

  const fuel = (
    id: number,
    tags: Record<string, string>,
    lat = 49.81,
    lon = 23.98,
  ): OsmElement => ({
    type: 'node',
    id,
    lat,
    lon,
    tags: { amenity: 'fuel', ...tags },
  });

  const elements: OsmElement[] = [
    fuel(1, { brand: 'WOG' }),
    fuel(2, { brand: 'БРСМ-Нафта', 'addr:street': 'вулиця Городоцька', 'addr:housenumber': '1' }),
    fuel(3, { brand: 'БРСМ' }),
    fuel(4, { brand: 'БРСМ-Нафта' }),
    fuel(5, { brand: 'Тиха Гавань' }), // a one-off brand → "other"
    { type: 'way', id: 6, center: { lat: 50.44, lon: 30.5 }, tags: { amenity: 'fuel' } },
  ];

  const stations = buildOsmStations(elements, places, new Set(['wog']));

  it('skips networks that have their own adapter', () => {
    expect(stations.map((s) => s.externalId)).not.toContain('node/1');
    expect(stations).toHaveLength(5);
  });

  it('groups brand spellings into one network and names stations by street', () => {
    const s2 = stations.find((s) => s.externalId === 'node/2')!;
    expect(s2).toMatchObject({
      name: 'БРСМ-Нафта, вулиця Городоцька, 1',
      address: 'Львів, вулиця Городоцька, 1',
      city: 'Львів',
      region: 'Львівська область',
      network: { slug: 'brsm' },
      fuels: null,
    });
    expect(stations.filter((s) => s.network?.slug === 'brsm')).toHaveLength(3);
  });

  it('puts rare brands and unbranded stations into "other"', () => {
    expect(stations.find((s) => s.externalId === 'node/5')).toMatchObject({
      name: 'Тиха Гавань Львів',
      network: OTHER_NETWORK,
    });
    expect(stations.find((s) => s.externalId === 'way/6')).toMatchObject({
      city: 'Київ',
      region: 'Київ',
      network: OTHER_NETWORK,
    });
  });
});
