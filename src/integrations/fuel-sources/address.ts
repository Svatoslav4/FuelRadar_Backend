// "область", "обл.", and typos seen in source data such as "облесть", "облсть".
const REGION_RE = /(^|\s)обл/i;
const LOCALITY_RE = /^\s*(м\.|м |с\.|село |смт\.?|селище |сел\.)\s*/i;
const DISTRICT_RE = /(р-н|район)$/i;

export interface ParsedAddress {
  address: string;
  city: string;
  region?: string;
  street?: string;
}

/**
 * Splits a one-line Ukrainian address such as
 * "Сумська область, м.Суми, Ковпаківський район, проспект Перемоги, 32/1".
 */
export function parseUaAddress(raw: string, cityHint?: string): ParsedAddress {
  const address = raw
    .replace(/^\s*Україна\s*,\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  const parts = address
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);

  const region = parts.find((p) => REGION_RE.test(p));
  const localityIndex = parts.findIndex((p) => LOCALITY_RE.test(p));
  const locality =
    localityIndex >= 0
      ? parts[localityIndex]
          .replace(LOCALITY_RE, '')
          .replace(/\s+\S+\s+(р-н|район)$/i, '') // "м.Київ Голосіївський р-н"
          .trim()
      : undefined;

  // Highway stations often have no locality at all; the region is the best "city" then.
  const city = cityHint?.trim() || locality || normalizeRegion(region) || 'Невідомо';
  // Kyiv is a region of its own, even when the source writes "Київська обл., м. Київ".
  const isKyiv = /^Київ$/i.test(city);

  // Everything after the locality, minus region/district parts, is the street part.
  const street = parts
    .slice(localityIndex + 1)
    .filter((p) => !REGION_RE.test(p) && !DISTRICT_RE.test(p))
    .join(', ');

  return {
    address,
    city,
    region: isKyiv ? 'Київ' : normalizeRegion(region),
    street: street || undefined,
  };
}

/**
 * One spelling per region: "Рівненська", "Рівненська обл.", "Львiвська облсть" → "... область".
 * "Київ", "Севастополь" and Crimea are kept as they are.
 */
export function normalizeRegion(region: string | null | undefined): string | undefined {
  const value = region?.replace(/\s+/g, ' ').trim();
  if (!value) return undefined;
  if (/^(Київ|Севастополь)$/i.test(value) || /Крим/i.test(value)) return value;

  const name = value.replace(/\s*обл\S*$/i, '').trim();
  return name ? `${name} область` : undefined;
}

/** Station display name: "<Brand>, <street, number>" or "<Brand> <city>". */
export function stationName(brand: string, street: string | undefined, city: string): string {
  const shortStreet = street?.split(', ').slice(0, 2).join(', ').slice(0, 80);
  return shortStreet ? `${brand}, ${shortStreet}` : `${brand} ${city}`;
}
