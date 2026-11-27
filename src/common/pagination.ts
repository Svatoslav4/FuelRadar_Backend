export interface PageMeta {
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface Page<T> {
  data: T[];
  meta: PageMeta;
}

/** The `{ data, meta }` shape every paginated list endpoint returns. */
export function toPage<T>(data: T[], total: number, page: number, limit: number): Page<T> {
  return { data, meta: { total, page, limit, totalPages: Math.ceil(total / limit) } };
}
