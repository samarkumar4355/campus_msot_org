"use client";

import {
  columnVisibilityFeature,
  rowPaginationFeature,
  rowSortingFeature,
  tableFeatures,
  useTable,
  type ColumnDef,
  type RowData,
  type SortingState,
  type Updater,
} from "@tanstack/react-table";
import { useId, useMemo, useState, type ReactNode } from "react";

import { Button } from "./button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "./dropdown-menu";
import { Skeleton } from "./feedback";
import { ArrowDownIcon, ArrowUpDownIcon, ArrowUpIcon, ColumnsIcon } from "./icons";
import { Pagination } from "./pagination";

import { cn } from "@/lib/cn";

/**
 * Server-driven data table (plan.md §15.1–§15.2): the server pages and sorts (TanStack Table runs
 * with manualPagination/manualSorting and only holds state), columns can be hidden, the header is
 * sticky, rows can have actions, and below 640 px rows render as stacked cards with key fields first
 * and the rest behind "More details".
 *
 * State lives in the caller's ListQuery (usually in the URL, see useUrlListQuery): pass `query` and
 * apply `onQueryChange`. Sorting or page-size changes reset to page 1.
 */

export interface DataTableColumn<TData> {
  /** Unique id; for sortable columns it is also the ListQuery sort key. */
  id: string;
  /** Visible header text, also used as the label in card mode and the column menu. */
  header: string;
  cell: (row: TData) => ReactNode;
  sortable?: boolean;
  /** Defaults to true. Columns that identify the row should set false. */
  hideable?: boolean;
  defaultHidden?: boolean;
  /** "end" right-aligns numbers (with tabular numerals). */
  align?: "start" | "end";
  /** Card mode: primary fields are always shown, secondary fields go behind "More details". */
  card?: "primary" | "secondary";
}

export interface DataTableQuery {
  page: number;
  pageSize: number;
  sort: { key: string; dir: "asc" | "desc" };
}

export interface DataTableProps<TData> {
  /** Accessible name of the table (and the card list). */
  caption: string;
  /** Show the caption visually (default) or keep it for screen readers only. */
  captionHidden?: boolean;
  columns: readonly DataTableColumn<TData>[];
  rows: readonly TData[];
  getRowId: (row: TData) => string;
  /** Total matching rows on the server. */
  total: number;
  query: DataTableQuery;
  onQueryChange: (next: DataTableQuery) => void;
  pageSizeOptions?: readonly number[];
  /** Per-row actions, e.g. a DropdownMenu; rendered in a final "Actions" column. */
  rowActions?: (row: TData) => ReactNode;
  /** Export button(s), placed in the toolbar. */
  exportSlot?: ReactNode | ((visibleColumns: readonly DataTableColumn<TData>[]) => ReactNode);
  /** Filters or search, placed at the start of the toolbar. */
  toolbar?: ReactNode;
  loading?: boolean;
  /** Shown instead of rows when there are none (use EmptyState). */
  empty?: ReactNode;
  /** "auto" switches at 640 px with CSS; "table"/"cards" force one layout. */
  layout?: "auto" | "table" | "cards";
  className?: string;
}

const features = tableFeatures({
  columnVisibilityFeature,
  rowSortingFeature,
  rowPaginationFeature,
});

function resolve<T>(updater: Updater<T>, current: T): T {
  return typeof updater === "function" ? (updater as (old: T) => T)(current) : updater;
}

const SKELETON_ROWS = 5;

export function DataTable<TData extends RowData>({
  caption,
  captionHidden = false,
  columns,
  rows,
  getRowId,
  total,
  query,
  onQueryChange,
  pageSizeOptions,
  rowActions,
  exportSlot,
  toolbar,
  loading = false,
  empty,
  layout = "auto",
  className,
}: DataTableProps<TData>) {
  const captionId = useId();
  const sortSelectId = useId();
  const byId = useMemo(() => new Map(columns.map((c) => [c.id, c])), [columns]);

  const tableColumns = useMemo<ColumnDef<typeof features, TData>[]>(
    () =>
      columns.map((column) => ({
        id: column.id,
        header: column.header,
        // Values are rendered from `cell`; the accessor only lets TanStack treat the column as sortable.
        accessorFn: () => column.id,
        enableSorting: column.sortable ?? false,
        enableHiding: column.hideable ?? true,
      })),
    [columns],
  );

  const [columnVisibility, setColumnVisibility] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(columns.filter((c) => c.defaultHidden).map((c) => [c.id, false])),
  );

  const sorting: SortingState = [{ id: query.sort.key, desc: query.sort.dir === "desc" }];
  const data = rows as TData[];

  const table = useTable({
    features,
    columns: tableColumns,
    data,
    getRowId: (row) => getRowId(row),
    rowCount: total,
    manualPagination: true,
    manualSorting: true,
    enableSortingRemoval: false,
    enableMultiSort: false,
    state: {
      sorting,
      pagination: { pageIndex: query.page - 1, pageSize: query.pageSize },
      columnVisibility,
    },
    onSortingChange: (updater) => {
      const next = resolve(updater, sorting)[0];
      if (next)
        onQueryChange({
          ...query,
          page: 1,
          sort: { key: next.id, dir: next.desc ? "desc" : "asc" },
        });
    },
    onColumnVisibilityChange: (updater) => {
      setColumnVisibility((current) => resolve(updater, current));
    },
  });

  const visibleColumns = table.getVisibleLeafColumns().flatMap((c) => byId.get(c.id) ?? []);
  const hideableColumns = table.getAllLeafColumns().filter((c) => c.getCanHide());
  const sortableColumns = columns.filter((c) => c.sortable);
  const tableRows = table.getRowModel().rows;
  const isEmpty = !loading && rows.length === 0;

  const explicitPrimary = visibleColumns.some((c) => c.card === "primary");
  const isPrimary = (column: DataTableColumn<TData>, index: number) =>
    explicitPrimary ? column.card === "primary" : column.card !== "secondary" && index < 3;

  const showTable = layout !== "cards";
  const showCards = layout !== "table";

  return (
    <div className={cn("flex flex-col gap-3", className)}>
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div className="flex min-w-0 flex-1 flex-wrap items-end gap-2">
          <h2 id={captionId} className={cn("text-xl font-semibold", captionHidden && "sr-only")}>
            {caption}
          </h2>
          {toolbar}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {typeof exportSlot === "function" ? exportSlot(visibleColumns) : exportSlot}
          {hideableColumns.length > 0 ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="secondary"
                  size="sm"
                  className={cn(
                    layout === "auto" && "hidden sm:inline-flex",
                    layout === "cards" && "hidden",
                  )}
                >
                  <ColumnsIcon />
                  Columns
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent>
                <DropdownMenuLabel>Show columns</DropdownMenuLabel>
                {hideableColumns.map((column) => (
                  <DropdownMenuCheckboxItem
                    key={column.id}
                    checked={column.getIsVisible()}
                    onCheckedChange={(checked) => {
                      column.toggleVisibility(checked);
                    }}
                    onSelect={(event) => {
                      event.preventDefault(); // keep the menu open for several toggles
                    }}
                  >
                    {byId.get(column.id)?.header ?? column.id}
                  </DropdownMenuCheckboxItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
        </div>
      </div>

      {isEmpty ? (
        <div>{empty ?? <p className="text-sm text-text-muted">No results.</p>}</div>
      ) : (
        <>
          {showTable ? (
            <div
              data-layout="table"
              className={cn(
                "max-h-[70vh] overflow-auto rounded-card border border-border-subtle",
                layout === "auto" && "hidden sm:block",
              )}
            >
              <table
                aria-labelledby={captionId}
                aria-busy={loading || undefined}
                className="w-full border-collapse text-sm"
              >
                <thead className="sticky top-0 z-10 bg-surface-sunken">
                  <tr>
                    {table.getVisibleLeafColumns().map((column) => {
                      const config = byId.get(column.id);
                      if (!config) return null;
                      const sorted = column.getIsSorted();
                      return (
                        <th
                          key={column.id}
                          scope="col"
                          aria-sort={
                            sorted === "asc"
                              ? "ascending"
                              : sorted === "desc"
                                ? "descending"
                                : undefined
                          }
                          className={cn(
                            "border-b border-border-subtle px-3 py-2 font-semibold whitespace-nowrap text-foreground",
                            config.align === "end" ? "text-right" : "text-left",
                          )}
                        >
                          {column.getCanSort() ? (
                            <button
                              type="button"
                              onClick={column.getToggleSortingHandler()}
                              className={cn(
                                "inline-flex items-center gap-1 rounded-[4px] hover:text-accent-text",
                                config.align === "end" && "flex-row-reverse",
                              )}
                            >
                              {config.header}
                              {sorted === "asc" ? (
                                <ArrowUpIcon />
                              ) : sorted === "desc" ? (
                                <ArrowDownIcon />
                              ) : (
                                <ArrowUpDownIcon className="text-text-muted" />
                              )}
                            </button>
                          ) : (
                            config.header
                          )}
                        </th>
                      );
                    })}
                    {rowActions ? (
                      <th
                        scope="col"
                        className="border-b border-border-subtle px-3 py-2 text-right"
                      >
                        <span className="sr-only">Actions</span>
                      </th>
                    ) : null}
                  </tr>
                </thead>
                <tbody>
                  {loading
                    ? Array.from({ length: SKELETON_ROWS }, (_, i) => (
                        <tr
                          key={`skeleton-${i}`}
                          className="border-b border-border-subtle last:border-0"
                        >
                          {visibleColumns.map((c) => (
                            <td key={c.id} className="px-3 py-2.5">
                              <Skeleton className="h-4 w-full" />
                            </td>
                          ))}
                          {rowActions ? <td /> : null}
                        </tr>
                      ))
                    : tableRows.map((row) => (
                        <tr
                          key={row.id}
                          className="border-b border-border-subtle last:border-0 hover:bg-surface-sunken"
                        >
                          {row.getVisibleCells().map((cell) => {
                            const config = byId.get(cell.column.id);
                            if (!config) return null;
                            return (
                              <td
                                key={cell.id}
                                className={cn(
                                  "px-3 py-2 align-top",
                                  config.align === "end" && "text-right tabular-nums",
                                )}
                              >
                                {config.cell(row.original)}
                              </td>
                            );
                          })}
                          {rowActions ? (
                            <td className="px-3 py-1.5 text-right align-top">
                              {rowActions(row.original)}
                            </td>
                          ) : null}
                        </tr>
                      ))}
                </tbody>
              </table>
            </div>
          ) : null}

          {showCards ? (
            <div
              data-layout="cards"
              className={cn("flex flex-col gap-2", layout === "auto" && "sm:hidden")}
            >
              {sortableColumns.length > 0 ? (
                <div className="flex items-center gap-2 text-sm">
                  <label htmlFor={sortSelectId} className="text-text-muted">
                    Sort by
                  </label>
                  <select
                    id={sortSelectId}
                    value={`${query.sort.key}:${query.sort.dir}`}
                    onChange={(e) => {
                      const [key = query.sort.key, dir] = e.target.value.split(":");
                      onQueryChange({
                        ...query,
                        page: 1,
                        sort: { key, dir: dir === "desc" ? "desc" : "asc" },
                      });
                    }}
                    className="flex-1 rounded-control border border-border-strong bg-surface px-2 py-1 text-foreground"
                  >
                    {sortableColumns.flatMap((c) => [
                      <option key={`${c.id}:asc`} value={`${c.id}:asc`}>
                        {c.header} (ascending)
                      </option>,
                      <option key={`${c.id}:desc`} value={`${c.id}:desc`}>
                        {c.header} (descending)
                      </option>,
                    ])}
                  </select>
                </div>
              ) : null}
              <ul
                aria-labelledby={captionId}
                aria-busy={loading || undefined}
                className="flex flex-col gap-2"
              >
                {loading
                  ? Array.from({ length: 3 }, (_, i) => (
                      <li
                        key={`skeleton-${i}`}
                        className="rounded-card border border-border-subtle p-3"
                      >
                        <Skeleton className="mb-2 h-5 w-1/2" />
                        <Skeleton className="h-4 w-full" />
                      </li>
                    ))
                  : tableRows.map((row) => {
                      const primary = visibleColumns.filter((c, i) => isPrimary(c, i));
                      const secondary = visibleColumns.filter((c, i) => !isPrimary(c, i));
                      return (
                        <li
                          key={row.id}
                          data-row-id={row.id}
                          className="flex flex-col gap-2 rounded-card border border-border-subtle bg-card-bg p-3 text-sm"
                        >
                          <dl className="grid grid-cols-[minmax(0,auto)_minmax(0,1fr)] gap-x-3 gap-y-1">
                            {primary.map((c) => (
                              <div key={c.id} className="contents">
                                <dt className="text-text-muted">{c.header}</dt>
                                <dd
                                  className={cn(
                                    "min-w-0 break-words",
                                    c.align === "end" && "tabular-nums",
                                  )}
                                >
                                  {c.cell(row.original)}
                                </dd>
                              </div>
                            ))}
                          </dl>
                          {secondary.length > 0 ? (
                            <details className="group">
                              <summary className="cursor-pointer text-accent-text">
                                More details
                              </summary>
                              <dl className="mt-2 grid grid-cols-[minmax(0,auto)_minmax(0,1fr)] gap-x-3 gap-y-1">
                                {secondary.map((c) => (
                                  <div key={c.id} className="contents">
                                    <dt className="text-text-muted">{c.header}</dt>
                                    <dd className="min-w-0 break-words">{c.cell(row.original)}</dd>
                                  </div>
                                ))}
                              </dl>
                            </details>
                          ) : null}
                          {rowActions ? (
                            <div className="flex justify-end">{rowActions(row.original)}</div>
                          ) : null}
                        </li>
                      );
                    })}
              </ul>
            </div>
          ) : null}
        </>
      )}

      <Pagination
        page={query.page}
        pageSize={query.pageSize}
        total={total}
        pageSizeOptions={pageSizeOptions}
        onPageChange={(page) => {
          onQueryChange({ ...query, page });
        }}
        onPageSizeChange={(pageSize) => {
          onQueryChange({ ...query, page: 1, pageSize });
        }}
      />
    </div>
  );
}
