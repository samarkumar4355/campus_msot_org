"use client";

import Link from "next/link";
import { useMemo, useState, type FormEvent } from "react";

import {
  STUDENT_COMPLETION_FILTERS,
  STUDENT_LIST_DEFINITION,
  STUDENT_LIST_STATUSES,
  type StudentCompletionFilter,
  type StudentListFilters,
  type StudentListQuery,
  type StudentListStatus,
} from "@campus-msot/core/list";

import type { Audience } from "@campus-msot/core/authz";
import type { StudentFilterOptions, StudentListRow } from "@campus-msot/core/dal";

import { ExportMenu } from "@/components/exports/export-menu";
import { Button } from "@/components/ui/button";
import { DataTable, type DataTableColumn, type DataTableQuery } from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/feedback";
import { Checkbox, Input, Select } from "@/components/ui/fields";
import { FilterBar, FilterDrawer, type AppliedFilter } from "@/components/ui/filters";
import { StatusChip, type StatusTone } from "@/components/ui/status-chip";
import { useUrlListQuery } from "@/lib/use-url-list-query";

const STATUS_META: Readonly<Record<StudentListStatus, { label: string; tone: StatusTone }>> = {
  active: { label: "Active", tone: "success" },
  invited: { label: "Invited", tone: "info" },
  inactive: { label: "Deactivated", tone: "warning" },
  graduated: { label: "Graduated", tone: "neutral" },
  transferred: { label: "Transferred", tone: "neutral" },
};

const COMPLETION_LABELS: Readonly<Record<StudentCompletionFilter, string>> = {
  complete: "Complete (100%)",
  incomplete: "Incomplete (< 100%)",
  missing_github: "Missing GitHub URL",
  missing_linkedin: "Missing LinkedIn URL",
  missing_resume: "Missing Resume URL",
  missing_leetcode: "Missing LeetCode handle",
};

export interface StudentListViewProps {
  readonly mode: "admin" | "hq";
  readonly audience: Audience;
  readonly rows: readonly StudentListRow[];
  readonly total: number;
  readonly filterOptions: StudentFilterOptions;
  /** Campus labels for HQ multi-campus batch filter disambiguation. */
  readonly campusOptions?: readonly { readonly id: string; readonly label: string }[];
  /** Initial server query (with any cookie campus filter applied for HQ). */
  readonly initialQuery: StudentListQuery;
  readonly selectedCampusLabel: string | null;
}

export function StudentListView({
  mode,
  audience,
  rows,
  total,
  filterOptions,
  campusOptions = [],
  initialQuery,
  selectedCampusLabel,
}: StudentListViewProps) {
  const [urlQuery, setUrlQuery] = useUrlListQuery(STUDENT_LIST_DEFINITION);
  // Keep URL query authoritative once hydrated while preserving server-injected HQ campus filter.
  const query: StudentListQuery = useMemo(
    () => ({
      ...urlQuery,
      filters: {
        ...urlQuery.filters,
        ...(mode === "hq" && !urlQuery.filters.campusId && initialQuery.filters.campusId
          ? { campusId: initialQuery.filters.campusId }
          : {}),
      },
    }),
    [urlQuery, mode, initialQuery.filters.campusId],
  );

  const [searchDraft, setSearchDraft] = useState(query.filters.q ?? "");

  const updateFilters = (nextFilters: StudentListFilters) => {
    const cleaned: StudentListFilters = { ...nextFilters };
    if (mode === "hq" && !nextFilters.campusId) {
      delete cleaned.campusId;
    }
    setUrlQuery(STUDENT_LIST_DEFINITION.update(urlQuery, { filters: cleaned }));
  };

  const clearAllFilters = () => {
    setSearchDraft("");
    setUrlQuery(STUDENT_LIST_DEFINITION.update(urlQuery, { filters: {} }));
  };

  const campusLabels = useMemo(
    () => new Map(campusOptions.map((c) => [c.id, c.label])),
    [campusOptions],
  );

  const batchLabels = useMemo(
    () =>
      new Map(
        filterOptions.batches.map((b) => {
          const campusPrefix =
            mode === "hq" && !selectedCampusLabel ? campusLabels.get(b.campusId) : undefined;
          return [b.id, campusPrefix ? `${campusPrefix} · ${b.label}` : b.label];
        }),
      ),
    [filterOptions.batches, mode, selectedCampusLabel, campusLabels],
  );

  const appliedFilters: AppliedFilter[] = [];
  if (query.filters.platform) {
    appliedFilters.push({
      key: "platform",
      label: `Linked platform: ${query.filters.platform}`,
      onRemove: () => updateFilters({ ...urlQuery.filters, platform: undefined }),
    });
  }
  if (query.filters.needsFollowup !== undefined) {
    appliedFilters.push({
      key: "needsFollowup",
      label: query.filters.needsFollowup ? "Needs follow-up" : "No follow-up flags",
      onRemove: () => updateFilters({ ...urlQuery.filters, needsFollowup: undefined }),
    });
  }
  if (query.filters.q) {
    appliedFilters.push({
      key: "q",
      label: `Search: ${query.filters.q}`,
      onRemove: () => {
        setSearchDraft("");
        updateFilters({ ...urlQuery.filters, q: undefined });
      },
    });
  }
  if (query.filters.batch) {
    appliedFilters.push({
      key: "batch",
      label: `Batch: ${batchLabels.get(query.filters.batch) ?? query.filters.batch}`,
      onRemove: () => updateFilters({ ...urlQuery.filters, batch: undefined }),
    });
  }
  if (query.filters.year !== undefined) {
    appliedFilters.push({
      key: "year",
      label: `Year: ${query.filters.year}`,
      onRemove: () => updateFilters({ ...urlQuery.filters, year: undefined }),
    });
  }
  if (query.filters.section) {
    appliedFilters.push({
      key: "section",
      label: `Section: ${query.filters.section}`,
      onRemove: () => updateFilters({ ...urlQuery.filters, section: undefined }),
    });
  }
  if (query.filters.track) {
    appliedFilters.push({
      key: "track",
      label: `Track: ${query.filters.track}`,
      onRemove: () => updateFilters({ ...urlQuery.filters, track: undefined }),
    });
  }
  if (query.filters.completion) {
    appliedFilters.push({
      key: "completion",
      label: `Profile: ${COMPLETION_LABELS[query.filters.completion]}`,
      onRemove: () => updateFilters({ ...urlQuery.filters, completion: undefined }),
    });
  }
  for (const status of query.filters.status ?? []) {
    appliedFilters.push({
      key: `status:${status}`,
      label: `Status: ${STATUS_META[status].label}`,
      onRemove: () => {
        const next = urlQuery.filters.status?.filter((s) => s !== status);
        updateFilters({
          ...urlQuery.filters,
          status: next && next.length > 0 ? next : undefined,
        });
      },
    });
  }

  const handleSearchSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = searchDraft.trim();
    updateFilters({ ...urlQuery.filters, q: trimmed.length > 0 ? trimmed : undefined });
  };

  const renderFilterControls = (idPrefix: string) => (
    <>
      <Select
        id={`${idPrefix}batch`}
        name="batch"
        label="Batch"
        placeholder="All batches"
        options={filterOptions.batches.map((b) => ({
          value: b.id,
          label: batchLabels.get(b.id) ?? b.label,
        }))}
        value={query.filters.batch ?? ""}
        onChange={(e) => {
          updateFilters({
            ...urlQuery.filters,
            batch: e.target.value || undefined,
          });
        }}
      />
      <Select
        id={`${idPrefix}year`}
        name="year"
        label="Year"
        placeholder="All years"
        options={filterOptions.years.map((y) => ({ value: String(y), label: `Year ${y}` }))}
        value={query.filters.year !== undefined ? String(query.filters.year) : ""}
        onChange={(e) => {
          updateFilters({
            ...urlQuery.filters,
            year: e.target.value ? Number(e.target.value) : undefined,
          });
        }}
      />
      <Select
        id={`${idPrefix}section`}
        name="section"
        label="Section"
        placeholder="All sections"
        options={filterOptions.sections.map((s) => ({ value: s, label: `Section ${s}` }))}
        value={query.filters.section ?? ""}
        onChange={(e) => {
          updateFilters({
            ...urlQuery.filters,
            section: e.target.value || undefined,
          });
        }}
      />
      <Select
        id={`${idPrefix}track`}
        name="track"
        label="Track"
        placeholder="All tracks"
        options={filterOptions.tracks.map((t) => ({ value: t, label: t }))}
        value={query.filters.track ?? ""}
        onChange={(e) => {
          updateFilters({
            ...urlQuery.filters,
            track: e.target.value || undefined,
          });
        }}
      />
      <Select
        id={`${idPrefix}completion`}
        name="completion"
        label="Profile completion"
        placeholder="Any completion"
        options={STUDENT_COMPLETION_FILTERS.map((key) => ({
          value: key,
          label: COMPLETION_LABELS[key],
        }))}
        value={query.filters.completion ?? ""}
        onChange={(e) => {
          const val = e.target.value as StudentCompletionFilter | "";
          updateFilters({
            ...urlQuery.filters,
            completion: val || undefined,
          });
        }}
      />
      <fieldset className="flex flex-col gap-1.5 sm:col-span-2 lg:col-span-3">
        <legend className="mb-1 text-sm font-medium">
          Activation status{" "}
          <span className="font-normal text-text-muted">(default: active &amp; invited)</span>
        </legend>
        <div className="flex flex-wrap gap-3">
          {STUDENT_LIST_STATUSES.map((status) => (
            <Checkbox
              key={status}
              id={`${idPrefix}status-${status}`}
              name="status"
              label={STATUS_META[status].label}
              checked={query.filters.status?.includes(status) ?? false}
              onChange={(e) => {
                const current = urlQuery.filters.status ?? [];
                const next = e.target.checked
                  ? [...current, status]
                  : current.filter((item) => item !== status);
                updateFilters({
                  ...urlQuery.filters,
                  status: next.length > 0 ? next : undefined,
                });
              }}
            />
          ))}
        </div>
      </fieldset>
    </>
  );

  const showPhoneColumn = audience === "campus_admin_staff" || audience === "super_admin";

  const columns = useMemo<readonly DataTableColumn<StudentListRow>[]>(() => {
    const base: DataTableColumn<StudentListRow>[] = [
      {
        id: "rollNo",
        header: "Roll number",
        sortable: true,
        hideable: false,
        card: "primary",
        cell: (row) => <span className="font-mono text-xs sm:text-sm">{row.rollNo}</span>,
      },
      {
        id: "fullName",
        header: "Name",
        sortable: true,
        hideable: false,
        card: "primary",
        cell: (row) => (
          <Link
            href={mode === "hq" ? `/hq/students/${row.id}` : `/admin/students/${row.id}`}
            className="font-medium text-accent-text underline"
          >
            {row.fullName}
          </Link>
        ),
      },
      ...(mode === "hq"
        ? [
            {
              id: "campus",
              header: "Campus",
              sortable: true,
              card: "secondary" as const,
              cell: (row: StudentListRow) => row.campusLabel,
            },
          ]
        : []),
      {
        id: "batch",
        header: "Batch",
        sortable: true,
        card: "primary",
        cell: (row) => row.batchLabel ?? "—",
      },
      {
        id: "year",
        header: "Year",
        sortable: true,
        align: "end",
        card: "secondary",
        cell: (row) => (row.yearOfStudy !== null ? `Year ${row.yearOfStudy}` : "—"),
      },
      {
        id: "section",
        header: "Section",
        sortable: true,
        card: "secondary",
        cell: (row) => row.sectionCode ?? "—",
      },
      {
        id: "track",
        header: "Track",
        defaultHidden: true,
        card: "secondary",
        cell: (row) => row.track ?? "—",
      },
      {
        id: "profileCompletion",
        header: "Profile completion",
        sortable: true,
        align: "end",
        card: "primary",
        cell: (row) => `${row.profileCompletion}%`,
      },
      {
        id: "status",
        header: "Activation status",
        sortable: true,
        card: "primary",
        cell: (row) => {
          const meta = STATUS_META[row.status];
          return (
            <StatusChip tone={meta.tone} size="sm">
              {meta.label}
            </StatusChip>
          );
        },
      },
      {
        id: "officialEmail",
        header: "Email",
        defaultHidden: true,
        card: "secondary",
        cell: (row) => row.officialEmail,
      },
      ...(showPhoneColumn
        ? [
            {
              id: "phone",
              header: "Phone",
              defaultHidden: true,
              card: "secondary" as const,
              cell: (row: StudentListRow) => row.phone ?? "—",
            },
          ]
        : []),
    ];
    return base;
  }, [mode, showPhoneColumn]);

  const tableQuery: DataTableQuery = {
    page: query.page,
    pageSize: query.pageSize,
    sort: query.sort,
  };

  const hasFilters = appliedFilters.length > 0 || Boolean(selectedCampusLabel);

  const exportParams = STUDENT_LIST_DEFINITION.toSearchParams(query);
  exportParams.delete("page");
  exportParams.delete("pageSize");
  const exportQueryString = exportParams.toString();
  const exportHref = exportQueryString
    ? `/api/v1/exports/students.csv?${exportQueryString}`
    : "/api/v1/exports/students.csv";

  return (
    <div className="flex flex-col gap-4">
      <form onSubmit={handleSearchSubmit} className="flex flex-wrap items-end gap-2">
        <Input
          id="student-search"
          name="q"
          label="Search students"
          placeholder="Name, roll number or email"
          value={searchDraft}
          onChange={(e) => setSearchDraft(e.target.value)}
          className="min-w-60 flex-1 sm:max-w-sm"
        />
        <Button type="submit" variant="secondary" size="sm">
          Search
        </Button>
      </form>

      <FilterBar applied={appliedFilters} onClearAll={clearAllFilters}>
        {renderFilterControls("bar-")}
      </FilterBar>
      <FilterDrawer applied={appliedFilters} onClearAll={clearAllFilters}>
        {renderFilterControls("drawer-")}
      </FilterDrawer>

      <DataTable
        caption={
          mode === "hq"
            ? selectedCampusLabel
              ? `Students · ${selectedCampusLabel}`
              : "All students"
            : "Campus students"
        }
        captionHidden
        columns={columns}
        rows={rows}
        getRowId={(row) => row.id}
        total={total}
        query={tableQuery}
        onQueryChange={(next) => {
          setUrlQuery(
            STUDENT_LIST_DEFINITION.update(urlQuery, {
              page: next.page,
              pageSize: next.pageSize,
              sort: {
                key: next.sort.key as StudentListQuery["sort"]["key"],
                dir: next.sort.dir,
              },
            }),
          );
        }}
        pageSizeOptions={STUDENT_LIST_DEFINITION.pageSizeOptions}
        exportSlot={(visibleColumns) => (
          <ExportMenu
            key={visibleColumns.map((column) => column.id).join(",")}
            csvHref={exportHref}
            defaultColumns={visibleColumns.map((column) => column.id)}
          />
        )}
        empty={
          <EmptyState
            title={hasFilters ? "No students match these filters" : "No active or invited students"}
            description={
              hasFilters
                ? "Clear or adjust the filters to see more students. Deactivated students appear when selected in the Activation status filter."
                : "No students are currently active or invited here. Use the Activation status filter to view deactivated, graduated or transferred records."
            }
            action={
              appliedFilters.length > 0 ? (
                <Button variant="secondary" size="sm" onClick={clearAllFilters}>
                  Clear filters
                </Button>
              ) : null
            }
          />
        }
      />
    </div>
  );
}
