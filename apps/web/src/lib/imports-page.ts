/**
 * Server loaders for the student import pages (Prompt 9.3): `/admin/students/import`,
 * `/hq/students/import`, `/admin/imports/[jobId]`, `/hq/imports/[jobId]`. The zone decides who may
 * enter (campus admins in /admin, the Super Admin in /hq); the `imports` Scope decides which jobs
 * exist for the caller (another campus's job is "not found").
 */
import {
  can,
  NotFoundError,
  scopeFor,
  type Audience,
  type Scope,
  type Viewer,
} from "@campus-msot/core/authz";
import { type DalExecutor } from "@campus-msot/core/dal";
import {
  getImportJob,
  listImportJobRows,
  listRecentImportJobs,
  type ImportJobListItem,
  type ImportJobRowView,
  type ImportJobView,
  type ImportRowAction,
} from "@campus-msot/core/imports";

export type ImportZone = "admin" | "hq";

export interface ImportPageDenied {
  readonly status: "denied";
  readonly whoCanSee: string;
  readonly backHref: string;
}

const IMPORT_ROW_ACTIONS: readonly ImportRowAction[] = ["create", "update", "unchanged", "reject"];
export const IMPORT_PREVIEW_PAGE_SIZE = 50;

async function importScope(
  viewer: Viewer,
  zone: ImportZone,
  db?: DalExecutor,
): Promise<{ status: "ok"; scope: Scope } | ImportPageDenied> {
  const whoCanSee =
    zone === "admin" ? "Campus Admins assigned to a campus." : "Mirai HQ Super Admins.";
  if (!viewer.authenticated) return { status: "denied", whoCanSee, backHref: "/login" };
  const backHref = viewer.grants.some((g) => g.role === "campus_admin")
    ? "/admin"
    : viewer.student
      ? "/app"
      : "/";
  if (zone === "admin") {
    const caGrant = viewer.grants.find((g) => g.role === "campus_admin");
    if (!caGrant || !can(viewer, "imports:students", { campusId: caGrant.campusId }).allowed) {
      return { status: "denied", whoCanSee, backHref };
    }
  } else if (!can(viewer, "tenancy:manage").allowed) {
    return { status: "denied", whoCanSee, backHref };
  }
  const scope = await scopeFor(viewer, "imports", "read", db ? { db } : {});
  return { status: "ok", scope };
}

export type ImportUploadPageData =
  | {
      readonly status: "ok";
      readonly audience: Audience;
      readonly recent: readonly ImportJobListItem[];
    }
  | ImportPageDenied;

export async function loadImportUploadPage(
  viewer: Viewer,
  zone: ImportZone,
  options: { readonly campusId?: string | null; readonly db?: DalExecutor } = {},
): Promise<ImportUploadPageData> {
  const access = await importScope(viewer, zone, options.db);
  if (access.status !== "ok") return access;
  const recent = await listRecentImportJobs(
    access.scope,
    { campusId: options.campusId ?? null, limit: 10 },
    options.db,
  );
  return { status: "ok", audience: access.scope.audience, recent };
}

export type ImportJobPageData =
  | {
      readonly status: "ok";
      readonly job: ImportJobView;
      readonly rows: readonly ImportJobRowView[];
      readonly total: number;
      readonly page: number;
      readonly pageSize: number;
      readonly action: ImportRowAction | null;
    }
  | { readonly status: "not_found" }
  | ImportPageDenied;

export async function loadImportJobPage(
  viewer: Viewer,
  zone: ImportZone,
  jobId: string,
  query: { readonly action?: string; readonly page?: string },
  db?: DalExecutor,
): Promise<ImportJobPageData> {
  const access = await importScope(viewer, zone, db);
  if (access.status !== "ok") return access;
  const action = IMPORT_ROW_ACTIONS.find((a) => a === query.action) ?? null;
  const pageNum = Number.parseInt(query.page ?? "1", 10);
  try {
    const job = await getImportJob(access.scope, jobId, db);
    const rows = await listImportJobRows(
      access.scope,
      jobId,
      {
        ...(action ? { action } : {}),
        page: Number.isFinite(pageNum) ? pageNum : 1,
        pageSize: IMPORT_PREVIEW_PAGE_SIZE,
      },
      db,
    );
    return { status: "ok", job, action, ...rows };
  } catch (error) {
    if (error instanceof NotFoundError) return { status: "not_found" };
    throw error;
  }
}
