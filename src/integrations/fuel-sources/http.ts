const USER_AGENT = 'FuelRadar/0.1 (+fuel price aggregator)';

export interface FetchOptions {
  timeoutMs?: number;
  retries?: number;
  method?: 'GET' | 'POST';
  headers?: Record<string, string>;
  /** Sent as application/x-www-form-urlencoded. */
  form?: Record<string, string>;
}

export async function fetchText(url: string, options: FetchOptions = {}): Promise<string> {
  const { timeoutMs = 15_000, retries = 2, method = 'GET', headers = {}, form } = options;
  let lastError: unknown;

  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        method,
        headers: {
          'User-Agent': USER_AGENT,
          ...(form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
          ...headers,
        },
        body: form ? new URLSearchParams(form).toString() : undefined,
        signal: AbortSignal.timeout(timeoutMs),
      });

      if (!res.ok) {
        throw new Error(`${method} ${url} → HTTP ${res.status}`);
      }

      return await res.text();
    } catch (error) {
      lastError = error;
      if (attempt < retries) {
        await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** attempt));
      }
    }
  }

  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

export async function fetchJson<T>(url: string, options: FetchOptions = {}): Promise<T> {
  const text = await fetchText(url, {
    ...options,
    headers: { Accept: 'application/json', ...options.headers },
  });
  return JSON.parse(text) as T;
}

/**
 * Pulls a JSON literal assigned in an inline script, e.g. `var objmap = {...};`.
 * Scans brackets while respecting string literals, so braces inside strings are fine.
 */
export function extractJsonAssignment<T>(html: string, marker: string): T {
  const start = html.indexOf(marker);
  if (start < 0) {
    throw new Error(`"${marker}" not found in page`);
  }

  let i = start + marker.length;
  while (/\s/.test(html[i])) i++;
  const open = html[i];
  if (open !== '{' && open !== '[') {
    throw new Error(`"${marker}" is not followed by a JSON object or array`);
  }

  let depth = 0;
  let inString = false;
  for (let j = i; j < html.length; j++) {
    const ch = html[j];
    if (inString) {
      if (ch === '\\') j++;
      else if (ch === '"') inString = false;
    } else if (ch === '"') {
      inString = true;
    } else if (ch === '{' || ch === '[') {
      depth++;
    } else if (ch === '}' || ch === ']') {
      depth--;
      if (depth === 0) {
        return JSON.parse(html.slice(i, j + 1)) as T;
      }
    }
  }

  throw new Error(`Unterminated JSON after "${marker}"`);
}

/** Parses "88,90 грн", "105.9грн", "61.90" → 88.9 / 105.9 / 61.9; null if there is no positive number. */
export function parsePrice(raw: string | number | null | undefined): number | null {
  if (raw === null || raw === undefined) return null;
  const match = String(raw)
    .replace(',', '.')
    .match(/\d+(\.\d+)?/);
  const price = match ? Math.round(Number(match[0]) * 100) / 100 : NaN;
  return price > 0 ? price : null;
}

/** Like Promise.all over `items.map(fn)`, but with at most `concurrency` calls in flight. */
export async function mapWithConcurrency<T, R>(
  items: readonly T[],
  concurrency: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = [];
  let next = 0;

  async function worker() {
    while (next < items.length) {
      const index = next++;
      results[index] = await fn(items[index]);
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker));
  return results;
}
