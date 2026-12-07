import { z } from "zod";

/**
 * The ListQuery contract (Prompt 3.4; plan.md §14.2 "ListDefinition"): one typed description of a
 * list's paging, sorting and filters, shared by the URL (search params), DataTable, server-side list
 * queries and exports (Phase 8 reuses it for both).
 *
 * URL format: `?page=2&pageSize=50&sort=name&dir=desc&campus=a&status=active&status=invited`.
 * Defaults are omitted from the URL, so a fresh list has a clean URL.
 *
 * - `definition.schema` / `parseStrict` are strict (for server inputs and exports): the wire format
 *   (search params as a record) is validated, and unknown keys or invalid values are errors.
 * - `fromSearchParams` is lenient (for user-editable URLs): an invalid value falls back to its
 *   default, and pageSize above the maximum is clamped. It never throws.
 */

export const MAX_PAGE_SIZE = 100;
export const SORT_DIRECTIONS = ["asc", "desc"] as const;
export type SortDirection = (typeof SORT_DIRECTIONS)[number];

/** Search-param names used by paging and sorting; filters may not use them. */
export const RESERVED_PARAMS = ["page", "pageSize", "sort", "dir"] as const;

/**
 * A filter is a Zod schema over URL strings: string-valued (`z.string()`, `z.enum()`,
 * `z.stringbool()`, `z.coerce.number()`, …) or an array of those for multi-value filters. Filters are
 * always optional.
 */
type FilterSchema = z.ZodType | z.ZodArray<z.ZodType>;
export type FilterShape = Record<string, FilterSchema>;
export type FilterValues<F extends FilterShape> = { [K in keyof F]?: z.output<F[K]> };

export interface ListQuery<S extends string = string, F extends FilterShape = FilterShape> {
  page: number;
  pageSize: number;
  sort: { key: S; dir: SortDirection };
  filters: FilterValues<F>;
}

export interface ListDefinitionInput<S extends string, F extends FilterShape> {
  sortKeys: readonly [S, ...S[]];
  defaultSort: { key: NoInfer<S>; dir: SortDirection };
  filters: F;
  defaultPageSize?: number;
  pageSizeOptions?: readonly number[];
}

/** Search params as a plain record: multi-value filters as arrays, everything else as strings. */
export type WireRecord = Record<string, string | string[]>;

export type SearchParamsInput =
  URLSearchParams | Record<string, string | readonly string[] | undefined>;

export interface ListDefinition<S extends string, F extends FilterShape> {
  sortKeys: readonly S[];
  defaultSort: { key: S; dir: SortDirection };
  defaultPageSize: number;
  pageSizeOptions: readonly number[];
  filterKeys: readonly (keyof F & string)[];
  /** Strict schema over the wire format (search params as a record) → ListQuery. */
  schema: z.ZodType<ListQuery<S, F>, WireRecord>;
  /** Strict parse of search params, for server inputs and exports: unknown keys and bad values fail. */
  parseStrict: (params: SearchParamsInput) => z.ZodSafeParseResult<ListQuery<S, F>>;
  defaults: () => ListQuery<S, F>;
  fromSearchParams: (params: SearchParamsInput) => ListQuery<S, F>;
  toSearchParams: (query: ListQuery<S, F>) => URLSearchParams;
  /** Returns a copy with changes applied; any change other than `page` resets to page 1. */
  update: (query: ListQuery<S, F>, changes: Partial<ListQuery<S, F>>) => ListQuery<S, F>;
}

function isArraySchema(schema: FilterSchema): schema is z.ZodArray<z.ZodType> {
  return schema instanceof z.ZodArray;
}

function getAll(params: SearchParamsInput, key: string): string[] {
  if (params instanceof URLSearchParams) return params.getAll(key);
  const value = params[key];
  if (value === undefined) return [];
  return typeof value === "string" ? [value] : [...value];
}

function serialise(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

export function defineList<const S extends string, F extends FilterShape>(
  input: ListDefinitionInput<S, F>,
): ListDefinition<S, F> {
  const defaultPageSize = input.defaultPageSize ?? 25;
  const pageSizeOptions = input.pageSizeOptions ?? [10, 25, 50, 100];
  const filterKeys = Object.keys(input.filters) as (keyof F & string)[];

  for (const key of filterKeys) {
    if ((RESERVED_PARAMS as readonly string[]).includes(key)) {
      throw new Error(`Filter "${key}" collides with a reserved list parameter`);
    }
  }
  if (!input.sortKeys.includes(input.defaultSort.key)) {
    throw new Error(`defaultSort.key "${input.defaultSort.key}" is not one of sortKeys`);
  }
  if (defaultPageSize < 1 || defaultPageSize > MAX_PAGE_SIZE) {
    throw new Error(`defaultPageSize must be between 1 and ${MAX_PAGE_SIZE}`);
  }

  const pageParam = z
    .string()
    .regex(/^\d+$/, "must be a positive whole number")
    .transform(Number)
    .pipe(z.number().int().min(1).max(Number.MAX_SAFE_INTEGER));

  const wireShape: Record<string, z.ZodType> = {
    page: pageParam.optional(),
    pageSize: pageParam.pipe(z.number().max(MAX_PAGE_SIZE)).optional(),
    sort: z.enum(input.sortKeys as unknown as [S, ...S[]]).optional(),
    dir: z.enum(SORT_DIRECTIONS).optional(),
  };
  for (const key of filterKeys) {
    const filter = input.filters[key];
    if (filter) wireShape[key] = filter.optional();
  }

  const schema = z.strictObject(wireShape).transform((wire): ListQuery<S, F> => {
    const filters: Record<string, unknown> = {};
    for (const key of filterKeys) if (wire[key] !== undefined) filters[key] = wire[key];
    return {
      page: (wire.page as number | undefined) ?? 1,
      pageSize: (wire.pageSize as number | undefined) ?? defaultPageSize,
      sort: {
        key: (wire.sort as S | undefined) ?? input.defaultSort.key,
        dir: (wire.dir as SortDirection | undefined) ?? input.defaultSort.dir,
      },
      filters: filters as FilterValues<F>,
    };
  }) as unknown as z.ZodType<ListQuery<S, F>, WireRecord>;

  const toRecord = (params: SearchParamsInput): WireRecord => {
    const keys =
      params instanceof URLSearchParams
        ? new Set(params.keys())
        : new Set(Object.keys(params).filter((k) => params[k] !== undefined));
    const record: WireRecord = {};
    for (const key of keys) {
      const values = getAll(params, key);
      const filter = (input.filters as Record<string, FilterSchema | undefined>)[key];
      record[key] = filter && isArraySchema(filter) ? values : (values[0] ?? "");
    }
    return record;
  };

  const parseStrict = (params: SearchParamsInput) => schema.safeParse(toRecord(params));

  const defaults = (): ListQuery<S, F> => ({
    page: 1,
    pageSize: defaultPageSize,
    sort: { ...input.defaultSort },
    filters: {},
  });

  const positiveInt = (raw: string | undefined): number | undefined => {
    if (raw === undefined || !/^\d+$/.test(raw)) return undefined;
    const n = Number(raw);
    return Number.isSafeInteger(n) && n >= 1 ? n : undefined;
  };

  const fromSearchParams = (params: SearchParamsInput): ListQuery<S, F> => {
    const query = defaults();
    const first = (key: string) => getAll(params, key)[0];

    query.page = positiveInt(first("page")) ?? 1;
    const size = positiveInt(first("pageSize"));
    if (size !== undefined) query.pageSize = Math.min(size, MAX_PAGE_SIZE);

    const sortKey = first("sort");
    if (sortKey !== undefined && (input.sortKeys as readonly string[]).includes(sortKey)) {
      query.sort.key = sortKey as S;
    }
    const dir = first("dir");
    if (dir === "asc" || dir === "desc") query.sort.dir = dir;

    const filters: Record<string, unknown> = {};
    for (const key of filterKeys) {
      const filter = input.filters[key];
      if (!filter) continue;
      const values = getAll(params, key).filter((v) => v !== "");
      if (values.length === 0) continue;
      if (isArraySchema(filter)) {
        const parsed = values
          .map((v) => filter.element.safeParse(v))
          .filter((r) => r.success)
          .map((r) => r.data);
        const unique = [...new Map(parsed.map((v) => [serialise(v), v])).values()];
        if (unique.length > 0) filters[key] = unique;
      } else {
        const parsed = filter.safeParse(values[0]);
        if (parsed.success) filters[key] = parsed.data;
      }
    }
    query.filters = filters as FilterValues<F>;
    return query;
  };

  const toSearchParams = (query: ListQuery<S, F>): URLSearchParams => {
    const params = new URLSearchParams();
    if (query.page !== 1) params.set("page", String(query.page));
    if (query.pageSize !== defaultPageSize) params.set("pageSize", String(query.pageSize));
    if (query.sort.key !== input.defaultSort.key) params.set("sort", query.sort.key);
    if (query.sort.dir !== input.defaultSort.dir) params.set("dir", query.sort.dir);
    for (const key of filterKeys) {
      const value = query.filters[key];
      if (value === undefined || value === null) continue;
      if (Array.isArray(value)) {
        for (const item of value) params.append(key, serialise(item));
      } else if (serialise(value) !== "") {
        params.set(key, serialise(value));
      }
    }
    return params;
  };

  const update = (query: ListQuery<S, F>, changes: Partial<ListQuery<S, F>>): ListQuery<S, F> => {
    const resetsPage = Object.keys(changes).some((k) => k !== "page");
    return {
      ...query,
      ...changes,
      page: changes.page ?? (resetsPage ? 1 : query.page),
    };
  };

  return {
    sortKeys: input.sortKeys,
    defaultSort: input.defaultSort,
    defaultPageSize,
    pageSizeOptions,
    filterKeys,
    schema,
    parseStrict,
    defaults,
    fromSearchParams,
    toSearchParams,
    update,
  };
}

/** Offset for SQL `OFFSET`, from a 1-based page. */
export function listOffset(query: Pick<ListQuery, "page" | "pageSize">): number {
  return (query.page - 1) * query.pageSize;
}
