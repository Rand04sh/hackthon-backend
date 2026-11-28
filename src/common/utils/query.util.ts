import { PaginationQueryDto } from '../dto/pagination-query.dto.js';

export interface QueryOptions {
  searchableFields?: string[];
  filterableFields?: string[];
  sortableFields?: string[];
}

export interface BuiltQuery {
  filter: Record<string, unknown>;
  sort: Record<string, 1 | -1>;
  skip: number;
  limit: number;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

const isPrimitive = (value: unknown): value is string | number | boolean =>
  ['string', 'number', 'boolean'].includes(typeof value);

export function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function buildSearchClause(
  search: string | undefined,
  fields: string[] = [],
): Record<string, unknown> {
  const term = search?.trim();
  if (!term || !fields.length) {
    return {};
  }
  const regex = escapeRegex(term);
  return {
    $or: fields.map((field) => ({
      [field]: { $regex: regex, $options: 'i' },
    })),
  };
}

export function buildFilterClause(
  filters: Record<string, unknown> | undefined,
  allowedFields: string[] = [],
): Record<string, unknown> {
  const clause: Record<string, unknown> = {};
  if (!filters) {
    return clause;
  }
  for (const field of allowedFields) {
    const value = filters[field];
    if (isPrimitive(value)) {
      clause[field] = value;
    }
  }
  return clause;
}

export function buildSortClause(
  sortBy: string | undefined,
  sortOrder: 'asc' | 'desc' | undefined,
  allowedFields: string[] = [],
): Record<string, 1 | -1> {
  if (sortBy && allowedFields.includes(sortBy)) {
    return { [sortBy]: sortOrder === 'desc' ? -1 : 1 };
  }
  return {};
}

export function buildQuery(
  query: PaginationQueryDto,
  options: QueryOptions = {},
): BuiltQuery {
  const page = query.page ?? 1;
  const limit = query.limit ?? 10;

  return {
    filter: {
      ...buildFilterClause(query.filters, options.filterableFields),
      ...buildSearchClause(query.search, options.searchableFields),
    },
    sort: buildSortClause(query.sortBy, query.sortOrder, options.sortableFields),
    skip: (page - 1) * limit,
    limit,
  };
}

export function paginationMeta(
  total: number,
  query: PaginationQueryDto,
): PaginationMeta {
  const page = query.page ?? 1;
  const limit = query.limit ?? 10;
  return {
    page,
    limit,
    total,
    totalPages: Math.ceil(total / limit),
  };
}
