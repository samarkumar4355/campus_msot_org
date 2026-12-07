"use client";

import { useActionState, useMemo, useState } from "react";
import { z } from "zod";

import { defineList } from "@campus-msot/core/list";

import { GallerySection } from "../_components/dev-sample";
import { submitSampleForm } from "./actions";

import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { DATA_STATES, DataStateBadge } from "@/components/ui/data-state-badge";
import { DataTable, type DataTableColumn } from "@/components/ui/data-table";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ErrorState } from "@/components/ui/error-state";
import {
  EmptyState,
  LoadingRegion,
  PermissionDenied,
  Skeleton,
  SkeletonText,
  StatTile,
} from "@/components/ui/feedback";
import { Checkbox, Input, RadioGroup, Select, Textarea } from "@/components/ui/fields";
import {
  AppliedFilterChips,
  FilterBar,
  FilterDrawer,
  type AppliedFilter,
} from "@/components/ui/filters";
import { FormStatusMessage, SubmitButton } from "@/components/ui/form";
import { DialogClose, Drawer, Modal } from "@/components/ui/modal";
import { SafeExternalLink } from "@/components/ui/safe-external-link";
import { STATUS_TONES, StatusChip, type StatusTone } from "@/components/ui/status-chip";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { Toaster, useToast } from "@/components/ui/toast";
import { Tooltip } from "@/components/ui/tooltip";
import { fieldError, initialFormState, submittedValue } from "@/lib/form-state";
import { useUrlListQuery } from "@/lib/use-url-list-query";

// ------------------------------------------------------------------ DEV SAMPLE data

const CAMPUSES = ["Campus A", "Campus B", "Campus C"] as const;
const STATUSES = ["active", "invited", "inactive"] as const;

interface SampleStudent {
  id: string;
  name: string;
  roll: string;
  campus: (typeof CAMPUSES)[number];
  status: (typeof STATUSES)[number];
  solved: number;
  email: string;
  github: string;
}

const SAMPLE_STUDENTS: SampleStudent[] = Array.from({ length: 57 }, (_, i) => {
  const n = String(i + 1).padStart(3, "0");
  return {
    id: `sample-${n}`,
    name: `Sample Student ${n}`,
    roll: `DEMO-${n}`,
    campus: CAMPUSES[i % 3] ?? "Campus A",
    status: STATUSES[(i * 7) % 3] ?? "active",
    solved: (i * 37) % 401,
    email: `sample${n}@students.mirai.test`,
    github: `https://github.com/msot-demo-${n}`,
  };
});

const sampleList = defineList({
  sortKeys: ["name", "roll", "solved"],
  defaultSort: { key: "name", dir: "asc" },
  defaultPageSize: 10,
  filters: {
    campus: z.enum(CAMPUSES),
    status: z.array(z.enum(STATUSES)),
  },
});

const STATUS_TONE: Record<SampleStudent["status"], StatusTone> = {
  active: "success",
  invited: "info",
  inactive: "neutral",
};

const COLUMNS: DataTableColumn<SampleStudent>[] = [
  {
    id: "name",
    header: "Name",
    cell: (r) => r.name,
    sortable: true,
    hideable: false,
    card: "primary",
  },
  { id: "roll", header: "Roll number", cell: (r) => r.roll, sortable: true, card: "primary" },
  {
    id: "solved",
    header: "Problems solved",
    cell: (r) => r.solved,
    sortable: true,
    align: "end",
    card: "primary",
  },
  { id: "campus", header: "Campus", cell: (r) => r.campus, card: "secondary" },
  {
    id: "status",
    header: "Status",
    cell: (r) => (
      <StatusChip tone={STATUS_TONE[r.status]} size="sm">
        {r.status}
      </StatusChip>
    ),
    card: "secondary",
  },
  { id: "email", header: "Email", cell: (r) => r.email, defaultHidden: true, card: "secondary" },
  {
    id: "github",
    header: "GitHub",
    cell: (r) => <SafeExternalLink href={r.github} />,
    card: "secondary",
  },
];

// ------------------------------------------------------------------ Sections

function ButtonsSection() {
  return (
    <GallerySection id="buttons" title="Buttons">
      <div className="flex flex-wrap items-center gap-3">
        <Button>Primary</Button>
        <Button variant="secondary">Secondary</Button>
        <Button variant="ghost">Ghost</Button>
        <Button variant="danger">Danger</Button>
        <Button size="sm">Small</Button>
        <Button loading loadingText="Saving…">
          Save
        </Button>
        <Button disabled>Disabled</Button>
      </div>
    </GallerySection>
  );
}

function FormSection() {
  const [state, formAction] = useActionState(submitSampleForm, initialFormState);
  return (
    <GallerySection id="form" title="Form (server action)">
      <form action={formAction} noValidate className="grid max-w-2xl gap-4">
        <FormStatusMessage
          state={state}
          fieldLabels={{
            name: "Full name",
            email: "Email",
            website: "Website",
            bio: "Bio",
            campus: "Campus",
            visibility: "Profile visibility",
            consent: "Sample data",
          }}
        />
        <Input
          id="name"
          name="name"
          label="Full name"
          required
          autoComplete="off"
          error={fieldError(state, "name")}
          defaultValue={submittedValue(state, "name")}
        />
        <Input
          id="email"
          name="email"
          type="email"
          label="Email"
          hint="Use a reserved .test address, e.g. you@students.mirai.test."
          required
          error={fieldError(state, "email")}
          defaultValue={submittedValue(state, "email")}
        />
        <Input
          id="website"
          name="website"
          type="url"
          label="Website"
          hint="Optional. Must start with https://."
          error={fieldError(state, "website")}
          defaultValue={submittedValue(state, "website")}
        />
        <Textarea
          id="bio"
          name="bio"
          label="Bio"
          hint="Up to 200 characters."
          error={fieldError(state, "bio")}
          defaultValue={submittedValue(state, "bio")}
        />
        <Select
          id="campus"
          name="campus"
          label="Campus"
          placeholder="Choose a campus"
          required
          options={[
            { value: "a", label: "Campus A" },
            { value: "b", label: "Campus B" },
            { value: "c", label: "Campus C" },
          ]}
          error={fieldError(state, "campus")}
          defaultValue={submittedValue(state, "campus") ?? ""}
        />
        <RadioGroup
          id="visibility"
          name="visibility"
          label="Profile visibility"
          required
          defaultValue={submittedValue(state, "visibility")}
          error={fieldError(state, "visibility")}
          options={[
            { value: "members", label: "Members", hint: "Signed-in students and staff" },
            { value: "campus", label: "My campus only" },
            { value: "private", label: "Only me" },
          ]}
        />
        <Checkbox
          id="consent"
          name="consent"
          label="I understand this form is a DEV SAMPLE and saves nothing"
          required
          error={fieldError(state, "consent")}
        />
        <div>
          <SubmitButton>Validate on the server</SubmitButton>
        </div>
      </form>
    </GallerySection>
  );
}

function OverlaysSection() {
  const toast = useToast();
  return (
    <GallerySection id="overlays" title="Overlays and navigation">
      <div className="flex flex-wrap items-center gap-3">
        <Modal
          trigger={<Button variant="secondary">Open modal</Button>}
          title="Edit display name"
          description="DEV SAMPLE dialog: focus is trapped until you close it."
          footer={
            <DialogClose asChild>
              <Button>Done</Button>
            </DialogClose>
          }
        >
          <Input name="display" label="Display name" defaultValue="Sample Student 001" />
        </Modal>
        <Drawer
          trigger={<Button variant="secondary">Open drawer</Button>}
          title="Details"
          description="DEV SAMPLE side drawer."
        >
          <p className="text-sm">Drawer content.</p>
        </Drawer>
        <ConfirmDialog
          trigger={<Button variant="danger">Revoke sessions</Button>}
          title="Revoke all sessions?"
          description="DEV SAMPLE: this would sign the student out everywhere."
          confirmLabel="Revoke"
          onConfirm={async () => {
            await new Promise((r) => setTimeout(r, 600));
            toast({ title: "Sessions revoked (DEV SAMPLE)", tone: "success" });
          }}
        />
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="secondary">Actions menu</Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <DropdownMenuLabel>Sample student</DropdownMenuLabel>
            <DropdownMenuItem onSelect={() => toast({ title: "Edit selected (DEV SAMPLE)" })}>
              Edit
            </DropdownMenuItem>
            <DropdownMenuItem disabled>Transfer</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              tone="danger"
              onSelect={() => toast({ title: "Deactivate selected (DEV SAMPLE)", tone: "warning" })}
            >
              Deactivate
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <Tooltip content="DEV SAMPLE tooltip: extra detail on hover or focus">
          <Button variant="ghost">Hover or focus me</Button>
        </Tooltip>
        <Button
          variant="secondary"
          onClick={() =>
            toast({ title: "Saved (DEV SAMPLE)", description: "A success toast.", tone: "success" })
          }
        >
          Show toast
        </Button>
        <Button
          variant="secondary"
          onClick={() =>
            toast({
              title: "Sync failed (DEV SAMPLE)",
              description: "Error toasts stay until dismissed.",
              tone: "danger",
            })
          }
        >
          Show error toast
        </Button>
      </div>
      <Tabs defaultValue="overview">
        <TabsList aria-label="Sample sections">
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="programming">Programming</TabsTrigger>
          <TabsTrigger value="oss">Open Source</TabsTrigger>
        </TabsList>
        <TabsContent value="overview">DEV SAMPLE overview panel.</TabsContent>
        <TabsContent value="programming">DEV SAMPLE programming panel.</TabsContent>
        <TabsContent value="oss">DEV SAMPLE open-source panel.</TabsContent>
      </Tabs>
    </GallerySection>
  );
}

function StatusSection({ now }: { now: string }) {
  const nowDate = useMemo(() => new Date(now), [now]);
  const ago = (hours: number) => new Date(nowDate.getTime() - hours * 3600_000).toISOString();
  const at: Partial<Record<(typeof DATA_STATES)[number], string>> = {
    ok: ago(3),
    stale: ago(24 * 5),
    fetch_failed: ago(30),
    manual_verified: ago(24 * 15),
  };
  return (
    <GallerySection id="status" title="Status and data states">
      <div className="flex flex-wrap gap-2">
        {(Object.keys(STATUS_TONES) as StatusTone[]).map((tone) => (
          <StatusChip key={tone} tone={tone}>
            {tone}
          </StatusChip>
        ))}
      </div>
      <ul className="flex flex-wrap gap-2">
        {DATA_STATES.map((state) => (
          <li key={state}>
            <DataStateBadge
              state={state}
              at={at[state]}
              now={nowDate}
              reason={state === "fetch_failed" ? "Platform rate limit" : undefined}
            />
          </li>
        ))}
      </ul>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile
          label="Problems solved"
          value={1234}
          unit="problems"
          footer={<DataStateBadge state="ok" at={ago(3)} now={nowDate} size="sm" />}
        />
        <StatTile label="Contest rating" value={null} description="Not provided by this platform" />
        <StatTile label="Merged PRs" value={0} description="Reported as zero by the source" />
        <StatTile
          label="Readiness"
          value="Almost"
          footer={
            <StatusChip tone="almost" size="sm">
              Almost ready
            </StatusChip>
          }
        />
      </div>
    </GallerySection>
  );
}

function StatesSection() {
  return (
    <GallerySection id="states" title="Empty, error, permission and loading states">
      <div className="grid gap-4 lg:grid-cols-2">
        <EmptyState
          title="No verified projects yet"
          description="Projects appear here after the campus team verifies them."
          action={<Button>Submit your first project</Button>}
        />
        <ErrorState onRetry={() => undefined} requestId="req_DEV_SAMPLE_01" />
        <PermissionDenied whoCanSee="Campus admins of this campus and the HQ team." />
        <LoadingRegion
          label="sample card"
          className="flex flex-col gap-3 rounded-card border border-border-subtle p-4"
        >
          <Skeleton className="h-6 w-1/2" />
          <SkeletonText lines={3} />
        </LoadingRegion>
      </div>
    </GallerySection>
  );
}

function LinksSection() {
  return (
    <GallerySection id="links" title="Safe external links">
      <ul className="flex flex-col gap-2 text-sm">
        <li>
          <SafeExternalLink href="https://github.com/msot-demo-001">
            GitHub profile
          </SafeExternalLink>
        </li>
        <li>
          <SafeExternalLink href="https://codeforces.com/profile/msot-demo-001" />
        </li>
        <li>
          Refused (javascript:):{" "}
          <SafeExternalLink
            href="javascript:alert(1)"
            fallback="Link hidden: not a secure https link"
          />
        </li>
        <li>
          Refused (credentials):{" "}
          <SafeExternalLink
            href="https://user:pass@example.com"
            fallback="Link hidden: contains credentials"
          />
        </li>
      </ul>
    </GallerySection>
  );
}

function TableSection() {
  const [query, setQuery] = useUrlListQuery(sampleList);
  const [loading, setLoading] = useState(false);

  // DEV SAMPLE "server": filter, sort and page in memory, as a real list endpoint would.
  const { rows, total } = useMemo(() => {
    const { campus, status } = query.filters;
    let list = SAMPLE_STUDENTS.filter(
      (s) => (!campus || s.campus === campus) && (!status?.length || status.includes(s.status)),
    );
    const { key, dir } = query.sort;
    list = [...list].sort((a, b) => {
      const cmp = key === "solved" ? a.solved - b.solved : a[key].localeCompare(b[key]);
      return dir === "asc" ? cmp : -cmp;
    });
    const start = (query.page - 1) * query.pageSize;
    return { rows: list.slice(start, start + query.pageSize), total: list.length };
  }, [query]);

  const applied: AppliedFilter[] = [
    ...(query.filters.campus
      ? [
          {
            key: "campus",
            label: `Campus: ${query.filters.campus}`,
            onRemove: () => {
              setQuery(
                sampleList.update(query, { filters: { ...query.filters, campus: undefined } }),
              );
            },
          },
        ]
      : []),
    ...(query.filters.status ?? []).map((s) => ({
      key: `status:${s}`,
      label: `Status: ${s}`,
      onRemove: () => {
        setQuery(
          sampleList.update(query, {
            filters: { ...query.filters, status: query.filters.status?.filter((x) => x !== s) },
          }),
        );
      },
    })),
  ];
  const clearAll = () => {
    setQuery(sampleList.update(query, { filters: {} }));
  };

  const controls = (
    <>
      <Select
        name="filter-campus"
        label="Campus"
        placeholder="All campuses"
        options={CAMPUSES.map((c) => ({ value: c, label: c }))}
        value={query.filters.campus ?? ""}
        onChange={(e) => {
          const value = e.target.value;
          const campus = CAMPUSES.find((c) => c === value);
          setQuery(sampleList.update(query, { filters: { ...query.filters, campus } }));
        }}
      />
      <fieldset className="flex flex-col gap-1.5">
        <legend className="mb-1 text-sm font-medium">Status</legend>
        <div className="flex flex-wrap gap-3">
          {STATUSES.map((s) => (
            <Checkbox
              key={s}
              name="filter-status"
              label={s}
              checked={query.filters.status?.includes(s) ?? false}
              onChange={(e) => {
                const current = query.filters.status ?? [];
                const status = e.target.checked ? [...current, s] : current.filter((x) => x !== s);
                setQuery(sampleList.update(query, { filters: { ...query.filters, status } }));
              }}
            />
          ))}
        </div>
      </fieldset>
    </>
  );

  return (
    <GallerySection id="table" title="DataTable, filters and pagination">
      <FilterBar applied={applied} onClearAll={clearAll}>
        {controls}
      </FilterBar>
      <FilterDrawer applied={applied} onClearAll={clearAll}>
        {controls}
      </FilterDrawer>
      <DataTable
        caption="Sample students"
        columns={COLUMNS}
        rows={rows}
        getRowId={(r) => r.id}
        total={total}
        query={query}
        onQueryChange={(next) => {
          setQuery({
            ...query,
            ...next,
            sort: {
              key: sampleList.sortKeys.find((k) => k === next.sort.key) ?? query.sort.key,
              dir: next.sort.dir,
            },
          });
        }}
        pageSizeOptions={sampleList.pageSizeOptions}
        loading={loading}
        exportSlot={
          <Button variant="secondary" size="sm" onClick={() => setLoading((v) => !v)}>
            {loading ? "Show rows" : "Show loading state"}
          </Button>
        }
        rowActions={(row) => (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm" aria-label={`Actions for ${row.name}`}>
                ⋯
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem>View (DEV SAMPLE)</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        empty={
          <EmptyState
            title="No students match these filters"
            description="Try removing a filter."
            action={<AppliedFilterChips filters={applied} onClearAll={clearAll} />}
          />
        }
      />
    </GallerySection>
  );
}

export function ComponentGallery({ now }: { now: string }) {
  return (
    <Toaster>
      <div className="flex flex-col gap-8">
        <GallerySection id="theme" title="Theme">
          <ThemeToggle className="self-start" />
        </GallerySection>
        <ButtonsSection />
        <FormSection />
        <OverlaysSection />
        <StatusSection now={now} />
        <StatesSection />
        <LinksSection />
        <TableSection />
      </div>
    </Toaster>
  );
}
