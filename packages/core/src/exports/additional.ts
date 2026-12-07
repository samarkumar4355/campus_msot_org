import { z } from "zod";

import { ACADEMIC_COLUMNS, academicContextSchema, getAcademicGrid } from "../academics";
import { ValidationError, type FieldAudienceCeiling, type Module, type Scope } from "../authz";
import { listAdminClubs } from "../clubs";
import { getHqComparison, listCampusTeam } from "../dal";
import { listAdminGrants } from "../dal/hq-admins";
import {
  getCampusYearMap,
  listHqCampuses,
  listHqCampusBatches,
  listHqCampusSections,
  listHqPrograms,
  listHqSessions,
} from "../dal/hq-structure";
import { listAllImportJobRows, listRecentImportJobs } from "../imports/jobs";
import { describeImportChange, importRowOutcome } from "../imports/report";
import { getJobsDashboard } from "../jobs/dashboard";
import { listAdminLandingCards } from "../landing";
import {
  ANALYTICS_FILTERS,
  COMPARISON_LIST,
  defineList,
  type FilterShape,
  type FilterValues,
} from "../list";
import { listSnapshots } from "../scoring/snapshot-read";
import { registerExportList } from "./define";

import type { CsvCellInput } from "./csv";
import type { Executor } from "@campus-msot/db";

type Column<Row> = readonly [key: keyof Row & string, label: string, sensitive?: boolean];
function flat<Row extends object, F extends FilterShape>(
  key: string,
  module: Module,
  filters: F,
  query: (scope: Scope, filters: FilterValues<F>, db: Executor) => Promise<readonly Row[]>,
  columns: readonly Column<Row>[],
  audience: FieldAudienceCeiling = "super_admin",
) {
  const list = defineList({
    sortKeys: ["row"] as const,
    defaultSort: { key: "row", dir: "asc" },
    filters,
  });
  return registerExportList({
    key,
    module,
    list,
    filters,
    query: async (scope, parsed, db) => {
      const rows = await query(scope, parsed.filters, db);
      return parsed.sort.dir === "desc" ? [...rows].reverse() : rows;
    },
    columns: columns.map(([key, header, sensitive]) => ({
      key,
      header,
      sensitive,
      audience,
      value: (row: Row): CsvCellInput => {
        const value: unknown = row[key];
        return value == null ||
          typeof value === "string" ||
          typeof value === "number" ||
          typeof value === "boolean" ||
          value instanceof Date
          ? value
          : JSON.stringify(value);
      },
    })),
  });
}

const CAMPUS = { campusId: z.uuid() };
function required(value: string | undefined, key: string): string {
  if (!value) throw new ValidationError(`Select ${key} before exporting.`);
  return value;
}

export const CAMPUSES_EXPORT = flat(
  "campuses",
  "tenancy",
  CAMPUS,
  (scope, f, db) => listHqCampuses(scope, { campusId: f.campusId }, db),
  [
    ["name", "Campus"],
    ["slug", "Slug"],
    ["city", "City"],
    ["state", "State"],
    ["status", "Status"],
    ["studentCount", "Students"],
    ["activeStudentCount", "Active students"],
    ["activeAdminCount", "Active admins"],
  ],
);
export const SESSIONS_EXPORT = flat(
  "sessions",
  "tenancy",
  {},
  (scope, _f, db) => listHqSessions(scope, db),
  [
    ["label", "Session"],
    ["startsOn", "Starts"],
    ["endsOn", "Ends"],
    ["isCurrent", "Current"],
  ],
);
export const PROGRAMS_EXPORT = flat(
  "programs",
  "tenancy",
  {},
  (scope, _f, db) => listHqPrograms(scope, db),
  [
    ["code", "Code"],
    ["name", "Program"],
    ["durationYears", "Duration (years)"],
  ],
);
export const BATCHES_EXPORT = flat(
  "batches",
  "tenancy",
  CAMPUS,
  (scope, f, db) => listHqCampusBatches(scope, required(f.campusId, "campus"), db),
  [
    ["label", "Batch"],
    ["programCode", "Program"],
    ["startYear", "Start year"],
    ["endYear", "End year"],
    ["status", "Status"],
    ["sectionCount", "Sections"],
    ["activeEnrolmentCount", "Active enrolments"],
  ],
);
export const SECTIONS_EXPORT = flat(
  "sections",
  "tenancy",
  CAMPUS,
  (scope, f, db) => listHqCampusSections(scope, required(f.campusId, "campus"), db),
  [
    ["batchLabel", "Batch"],
    ["code", "Section"],
    ["activeEnrolmentCount", "Active enrolments"],
    ["totalEnrolmentCount", "All enrolments"],
  ],
);
export const YEAR_MAP_EXPORT = flat(
  "year-map",
  "tenancy",
  CAMPUS,
  async (scope, f, db) => {
    const campusId = required(f.campusId, "campus");
    const [map, batches, sessions] = await Promise.all([
      getCampusYearMap(scope, campusId, db),
      listHqCampusBatches(scope, campusId, db),
      listHqSessions(scope, db),
    ]);
    return map.map((row) => ({
      batch: batches.find((b) => b.id === row.batchId)?.label ?? row.batchId,
      session: sessions.find((s) => s.id === row.sessionId)?.label ?? row.sessionId,
      year: row.yearOfStudy,
    }));
  },
  [
    ["batch", "Batch"],
    ["session", "Session"],
    ["year", "Year of study"],
  ],
);
export const ADMINS_EXPORT = flat(
  "admins",
  "admin_team",
  { ...CAMPUS, history: z.enum(["true", "false"]) },
  (scope, f, db) =>
    listAdminGrants(scope, { campusId: f.campusId, history: f.history === "true" }, db),
  [
    ["name", "Name"],
    ["email", "Email", true],
    ["campusLabel", "Campus"],
    ["title", "Title"],
    ["kind", "Kind"],
    ["state", "Status"],
    ["grantedAt", "Granted at"],
    ["grantedByName", "Granted by"],
    ["revokedAt", "Revoked at"],
    ["reason", "Reason"],
  ],
);
export const TEAM_EXPORT = flat(
  "team",
  "admin_team",
  CAMPUS,
  (scope, f, db) => listCampusTeam(scope, f.campusId, db),
  [
    ["name", "Name"],
    ["title", "Title"],
    ["lastLogin", "Last login"],
    ["lastActivity", "Last activity"],
  ],
  "campus_admin_student",
);
export const CLUBS_EXPORT = flat(
  "clubs",
  "events_clubs",
  {},
  async (scope, _f, db) =>
    (await listAdminClubs(scope, db)).map((row) => ({
      name: row.club.name,
      category: row.club.category,
      campus: row.campusName,
      lead: row.leadName,
      members: row.memberCount,
      creator: row.creatorName,
      updater: row.updaterName,
    })),
  [
    ["name", "Club"],
    ["category", "Category"],
    ["campus", "Campus"],
    ["lead", "Lead"],
    ["members", "Members"],
    ["creator", "Created by"],
    ["updater", "Updated by"],
  ],
  "campus_admin_student",
);
export const SNAPSHOTS_EXPORT = flat(
  "snapshots",
  "readiness",
  {},
  (scope, _f, db) => listSnapshots(scope, db),
  [
    ["label", "Quarter"],
    ["status", "Status"],
    ["note", "Note"],
    ["takenAt", "Captured at"],
    ["configVersionId", "Scoring version"],
    ["hiddenAt", "Hidden at"],
  ],
);
export const IMPORTS_EXPORT = flat(
  "imports",
  "imports",
  CAMPUS,
  (scope, f, db) => listRecentImportJobs(scope, { campusId: f.campusId, unpaginated: true }, db),
  [
    ["campusLabel", "Campus"],
    ["fileName", "File"],
    ["status", "Status"],
    ["createdAt", "Created at"],
    ["summary", "Summary"],
  ],
  "campus_admin_student",
);
export const IMPORT_ROWS_EXPORT = flat(
  "imports.rows",
  "imports",
  { jobId: z.uuid() },
  async (scope, f, db) => {
    const { job, rows } = await listAllImportJobRows(scope, required(f.jobId, "import job"), db);
    return rows.map((row) => ({
      row_no: row.rowNo,
      roll_no: row.rollNo,
      planned_action: row.action,
      outcome: importRowOutcome(job, row),
      changes: row.diff.map(describeImportChange).join("; "),
      errors: row.errors.map((error) => error.message).join("; "),
      activation_email: row.activationOutcome ?? "",
    }));
  },
  [
    ["row_no", "Row"],
    ["roll_no", "Roll number", true],
    ["planned_action", "Planned action"],
    ["outcome", "Outcome"],
    ["changes", "Changes", true],
    ["errors", "Rejection reasons", true],
    ["activation_email", "Activation email"],
  ],
  "campus_admin_student",
);
export const LANDING_EXPORT = flat(
  "landing.cards",
  "settings",
  {},
  async (scope, _f, db) =>
    (await listAdminLandingCards(scope, db)).map((row) => ({
      ...row.card,
      creatorName: row.creatorName,
      updaterName: row.updaterName,
    })),
  [
    ["title", "Title"],
    ["order", "Order"],
    ["active", "Active"],
    ["link", "Link"],
    ["creatorName", "Created by"],
    ["updaterName", "Updated by"],
  ],
);

const ACADEMIC_FILTERS = {
  ...CAMPUS,
  batchId: z.uuid(),
  sessionId: z.uuid(),
  semesterNo: z.coerce.number().int().min(1).max(12),
};
/** SGPA grid export: SGPA is the only academic mark kept. */
export const ACADEMIC_EXPORTS = [
  flat<Record<string, string>, typeof ACADEMIC_FILTERS>(
    "academics.semester",
    "academics",
    ACADEMIC_FILTERS,
    async (scope, f, db) => {
      const parsed = academicContextSchema.safeParse({ ...f, semesterNo: f.semesterNo ?? 1 });
      if (!parsed.success) throw new ValidationError("Select a valid academic grid context.");
      return (await getAcademicGrid(scope, parsed.data, db)).map((row) => ({
        rollNo: row.rollNo,
        name: row.name,
        ...row.values,
      }));
    },
    [
      ["rollNo", "Roll number", true],
      ["name", "Student"],
      ...ACADEMIC_COLUMNS.map((column) => [column.key, column.label, true] as const),
    ],
    // Campus managers enter SGPA and export their own campus; HQ exports every campus.
    "campus_admin_student",
  ),
];

export const COMPARISON_EXPORT = registerExportList({
  key: "campus.comparison",
  module: "reports",
  list: COMPARISON_LIST,
  filters: ANALYTICS_FILTERS,
  query: async (scope, query, db) => {
    const rows = await getHqComparison(scope, query.filters, db);
    return query.sort.dir === "desc" ? [...rows].reverse() : rows;
  },
  columns: [
    ...(
      [
        "campus",
        "students",
        "activationPct",
        "profilePct",
        "readiness",
        "ready",
        "almost",
        "needsWork",
        "unscored",
        "leetcodeMedian",
        "codeforcesMedian",
        "prsOpen",
        "prsMerged",
        "prsClosed",
        "contributorsPct",
        "verifiedProjects",
        "hackathonPoints",
        "liveOpportunities",
        "sgpa",
      ] as const
    ).map((key) => ({
      key,
      header: key.replace(/([a-z])([A-Z])/g, "$1 $2"),
      audience: "super_admin" as const,
      sensitive: key === "sgpa",
      value: (row: Awaited<ReturnType<typeof getHqComparison>>[number]) => row[key],
    })),
    {
      key: "platforms",
      header: "Platform adoption",
      audience: "super_admin",
      value: (row) =>
        row.platforms
          .map((p) => `${p.platform}: ${p.linked} (${p.percent ?? "unknown"}%)`)
          .join("; "),
    },
  ],
});

export const JOB_QUEUE_EXPORT = flat(
  "jobs.queues",
  "integrations",
  {},
  async (scope, _f, db) => (await getJobsDashboard(scope, db, true)).queues,
  [
    ["name", "Queue"],
    ["created", "Created"],
    ["retry", "Retry"],
    ["active", "Active"],
    ["completed", "Completed"],
    ["failed", "Failed"],
    ["cancelled", "Cancelled"],
  ],
);
export const JOB_RUNS_EXPORT = flat(
  "jobs.runs",
  "integrations",
  {},
  async (scope, _f, db) => (await getJobsDashboard(scope, db, true)).runs,
  [
    ["id", "Job"],
    ["name", "Queue"],
    ["state", "State"],
    ["attempts", "Attempts"],
    ["createdAt", "Created at"],
    ["completedAt", "Completed at"],
    ["reason", "Reason"],
  ],
);
export const JOB_FAILURES_EXPORT = flat(
  "jobs.failures",
  "integrations",
  {},
  async (scope, _f, db) => (await getJobsDashboard(scope, db, true)).failures,
  [
    ["id", "Job"],
    ["name", "Queue"],
    ["state", "State"],
    ["attempts", "Attempts"],
    ["createdAt", "Created at"],
    ["completedAt", "Completed at"],
    ["reason", "Reason"],
  ],
);
export const JOB_WORKERS_EXPORT = flat(
  "jobs.workers",
  "integrations",
  {},
  async (scope, _f, db) => (await getJobsDashboard(scope, db, true)).workers,
  [
    ["id", "Worker"],
    ["startedAt", "Started at"],
    ["lastSeenAt", "Last heartbeat"],
    ["stoppedAt", "Stopped at"],
  ],
);
export const JOB_ADAPTERS_EXPORT = flat(
  "jobs.adapters",
  "integrations",
  {},
  async (scope, _f, db) => (await getJobsDashboard(scope, db, true)).adapters,
  [
    ["platform", "Platform"],
    ["degraded", "Degraded"],
    ["lastCanaryAt", "Last canary"],
    ["lastCanaryOkAt", "Last successful canary"],
    ["failureReason", "Failure code"],
  ],
);
