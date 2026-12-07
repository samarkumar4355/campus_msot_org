"use client";

import Link from "next/link";
import { useMemo, useState } from "react";

import { DataTable, type DataTableColumn, type DataTableQuery } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/feedback";
import { StatusChip } from "@/components/ui/status-chip";

export interface CampusTableRow {
  readonly id: string;
  readonly slug: string;
  readonly label: string;
  readonly location: string;
  readonly status: "active" | "inactive" | "archived";
  readonly studentCount: number;
  readonly activeStudentCount: number;
  readonly activeAdminCount: number;
}

const STATUS_TONE = { active: "success", inactive: "neutral", archived: "warning" } as const;

const columns: readonly DataTableColumn<CampusTableRow>[] = [
  {
    id: "label",
    header: "Campus",
    sortable: true,
    hideable: false,
    card: "primary",
    cell: (row) => (
      <Link href={`/hq/campuses/${row.slug}`} className="font-medium text-accent-text underline">
        {row.label}
      </Link>
    ),
  },
  {
    id: "status",
    header: "Status",
    sortable: true,
    card: "primary",
    cell: (row) => (
      <StatusChip tone={STATUS_TONE[row.status]} size="sm">
        {row.status}
      </StatusChip>
    ),
  },
  { id: "location", header: "Location", card: "secondary", cell: (row) => row.location || "—" },
  {
    id: "studentCount",
    header: "Students",
    sortable: true,
    align: "end",
    card: "primary",
    cell: (row) => `${row.studentCount} (${row.activeStudentCount} active or invited)`,
  },
  {
    id: "activeAdminCount",
    header: "Active admins",
    sortable: true,
    align: "end",
    card: "secondary",
    cell: (row) => row.activeAdminCount,
  },
];

function compare(a: CampusTableRow, b: CampusTableRow, key: string): number {
  if (key === "studentCount") return a.studentCount - b.studentCount;
  if (key === "activeAdminCount") return a.activeAdminCount - b.activeAdminCount;
  if (key === "status") return a.status.localeCompare(b.status);
  return a.label.localeCompare(b.label);
}

/** Campus list (P7-AC-1). The list is small, so sorting and paging happen in the browser. */
export function CampusTable({
  rows,
  filtered,
}: {
  rows: readonly CampusTableRow[];
  filtered: boolean;
}) {
  const [query, setQuery] = useState<DataTableQuery>({
    page: 1,
    pageSize: 25,
    sort: { key: "label", dir: "asc" },
  });
  const pageRows = useMemo(() => {
    const sorted = [...rows].sort((a, b) => {
      const result = compare(a, b, query.sort.key);
      return query.sort.dir === "asc" ? result : -result;
    });
    const start = (query.page - 1) * query.pageSize;
    return sorted.slice(start, start + query.pageSize);
  }, [rows, query]);

  return (
    <DataTable
      caption="Campuses"
      captionHidden
      columns={columns}
      rows={pageRows}
      getRowId={(row) => row.id}
      total={rows.length}
      query={query}
      onQueryChange={setQuery}
      empty={
        <EmptyState
          title={filtered ? "No campus matches the campus filter" : "No campuses yet"}
          description={
            filtered
              ? "Choose “All campuses” in the top bar to see every campus."
              : "Add the first campus with the form below."
          }
          action={null}
        />
      }
    />
  );
}
