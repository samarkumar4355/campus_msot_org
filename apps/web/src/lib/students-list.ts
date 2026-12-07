/**
 * Server loaders for `/admin/students` and `/hq/students` (Prompt 8.2).
 * Extracted into `src/lib/` so both App Router Server Components and the authorization matrix
 * integration runner can execute the real guard, scope, DS-1 tamper audit, and DAL list queries.
 */
import {
  ForbiddenError,
  NotFoundError,
  UnauthenticatedError,
  can,
  recordAuthzDenied,
  scopeFor,
  type Audience,
  type Scope,
  type Viewer,
} from "@campus-msot/core/authz";
import {
  getStudentDetail,
  getStudentFilterOptions,
  listActivePublicCampuses,
  listCampusBatchesWithSections,
  listHqCampusOptions,
  listHandleConflicts,
  listStudentActivity,
  listStudentHandles,
  listStudents,
  listTransferTargets,
  type DalExecutor,
  type HandleConflictView,
  type HqCampusOption,
  type StudentActivityItem,
  type StudentDetailView,
  type StudentFilterOptions,
  type StudentHandleView,
  type StudentListPageResult,
  type TransferTargetCampusOption,
} from "@campus-msot/core/dal";
import {
  STUDENT_LIST_DEFINITION,
  type SearchParamsInput,
  type StudentListQuery,
} from "@campus-msot/core/list";

export interface StudentsPageSuccess {
  readonly allowed: true;
  readonly audience: Audience;
  readonly campusName: string | null;
  readonly campusOptions: readonly HqCampusOption[];
  readonly selectedCampusId: string | null;
  readonly query: StudentListQuery;
  readonly result: StudentListPageResult;
  readonly filterOptions: StudentFilterOptions;
}

export interface StudentsPageDenied {
  readonly allowed: false;
  readonly reason: "unauthenticated" | "forbidden";
  readonly whoCanSee: string;
  readonly backHref: string;
}

export type StudentsPageData = StudentsPageSuccess | StudentsPageDenied;

function readQueryParam(params: SearchParamsInput, ...keys: readonly string[]): string | undefined {
  for (const key of keys) {
    const value = params instanceof URLSearchParams ? (params.get(key) ?? undefined) : params[key];
    const first: string | undefined = typeof value === "string" ? value : value?.[0];
    if (typeof first === "string" && first.trim().length > 0) {
      return first.trim();
    }
  }
  return undefined;
}

export interface LoadStudentsPageDeps {
  readonly db?: DalExecutor;
  readonly requestId?: string | null;
  readonly hqCampusCookieId?: string | null;
}

/**
 * Load `/admin/students` for a Campus Admin. Any `?campusId=` or `?campus=` that differs from
 * `role_assignment.campus_id` triggers DS-1 `ForbiddenError` and writes `authz.denied`.
 */
export async function loadAdminStudentsPage(
  viewer: Viewer,
  rawSearchParams: SearchParamsInput,
  deps: LoadStudentsPageDeps = {},
): Promise<StudentsPageData> {
  if (!viewer.authenticated) {
    return {
      allowed: false,
      reason: "unauthenticated",
      whoCanSee: "Campus Admins assigned to a campus.",
      backHref: "/login",
    };
  }

  const caGrant = viewer.grants.find((g) => g.role === "campus_admin");
  if (!caGrant || !can(viewer, "students:read", { campusId: caGrant.campusId }).allowed) {
    return {
      allowed: false,
      reason: "forbidden",
      whoCanSee: "Campus Admins assigned to a campus.",
      backHref: viewer.student ? "/app" : "/",
    };
  }

  const requestedCampusId = readQueryParam(rawSearchParams, "campusId", "campus");
  let scope: Scope;
  try {
    scope = await scopeFor(viewer, "students", "read", {
      ...(deps.db ? { db: deps.db } : {}),
      ...(requestedCampusId !== undefined ? { requestedCampusId } : {}),
    });
  } catch (error) {
    if (error instanceof UnauthenticatedError) {
      return {
        allowed: false,
        reason: "unauthenticated",
        whoCanSee: "Campus Admins assigned to a campus.",
        backHref: "/login",
      };
    }
    if (error instanceof ForbiddenError) {
      if (requestedCampusId !== undefined && requestedCampusId !== caGrant.campusId) {
        await recordAuthzDenied(
          {
            viewer,
            actionKey: "route.admin.students",
            module: "students",
            assignedCampusId: caGrant.campusId,
            requestedCampusId,
            detail: "Tampered campusId query parameter on /admin/students.",
            requestId: deps.requestId ?? null,
          },
          deps.db ? { db: deps.db } : {},
        );
      }
      return {
        allowed: false,
        reason: "forbidden",
        whoCanSee: "Campus Admins assigned to the requested campus, or Mirai HQ Super Admins.",
        backHref: "/admin/students",
      };
    }
    throw error;
  }

  const parsed = STUDENT_LIST_DEFINITION.fromSearchParams(rawSearchParams);
  // Campus admins cannot pass a cross-campus filter; campusId stays strictly undefined (own campus).
  const query: StudentListQuery = {
    ...parsed,
    filters: { ...parsed.filters, campusId: undefined },
  };

  const [campuses, result, filterOptions] = await Promise.all([
    listActivePublicCampuses(scope, deps.db),
    listStudents(scope, query, deps.db),
    getStudentFilterOptions(scope, {}, deps.db),
  ]);
  const campusName = campuses[0]?.displayLabel ?? campuses[0]?.name ?? "Assigned campus";

  return {
    allowed: true,
    audience: scope.audience,
    campusName,
    campusOptions: [],
    selectedCampusId: caGrant.campusId,
    query,
    result,
    filterOptions,
  };
}

/**
 * Load `/hq/students` for a Super Admin. The HqShell campus selector (`hqCampusCookieId`) or
 * `?campusId=` filters rows without narrowing `Scope` (DS-5).
 */
export async function loadHqStudentsPage(
  viewer: Viewer,
  rawSearchParams: SearchParamsInput,
  deps: LoadStudentsPageDeps = {},
): Promise<StudentsPageData> {
  if (!viewer.authenticated) {
    return {
      allowed: false,
      reason: "unauthenticated",
      whoCanSee: "Mirai HQ Super Admins.",
      backHref: "/login",
    };
  }

  if (!can(viewer, "tenancy:manage").allowed) {
    const hasCa = viewer.grants.some((g) => g.role === "campus_admin");
    return {
      allowed: false,
      reason: "forbidden",
      whoCanSee: "Mirai HQ Super Admins.",
      backHref: hasCa ? "/admin" : viewer.student ? "/app" : "/",
    };
  }

  const scope = await scopeFor(viewer, "students", "read", deps.db ? { db: deps.db } : {});
  const campusOptions = await listHqCampusOptions(scope, deps.db);

  const parsed = STUDENT_LIST_DEFINITION.fromSearchParams(rawSearchParams);
  const urlCampus = parsed.filters.campusId
    ? campusOptions.find((o) => o.id === parsed.filters.campusId)
    : undefined;
  const cookieCampus =
    !urlCampus && deps.hqCampusCookieId
      ? campusOptions.find((o) => o.id === deps.hqCampusCookieId)
      : undefined;
  const selectedCampus = urlCampus ?? cookieCampus ?? null;

  const query: StudentListQuery = selectedCampus
    ? { ...parsed, filters: { ...parsed.filters, campusId: selectedCampus.id } }
    : { ...parsed, filters: { ...parsed.filters, campusId: undefined } };

  const [result, filterOptions] = await Promise.all([
    listStudents(scope, query, deps.db),
    getStudentFilterOptions(scope, { campusId: selectedCampus?.id ?? null }, deps.db),
  ]);

  return {
    allowed: true,
    audience: scope.audience,
    campusName: selectedCampus?.label ?? null,
    campusOptions,
    selectedCampusId: selectedCampus?.id ?? null,
    query,
    result,
    filterOptions,
  };
}

export interface BatchWithSectionsOption {
  readonly id: string;
  readonly campusId: string;
  readonly label: string;
  readonly sections: readonly { readonly id: string; readonly code: string }[];
}

export type StudentDetailPageData =
  | {
      readonly status: "ok";
      readonly audience: Audience;
      readonly detail: StudentDetailView;
      readonly activity: readonly StudentActivityItem[];
      readonly batches: readonly BatchWithSectionsOption[];
      readonly transferTargets: readonly TransferTargetCampusOption[];
      readonly handles: readonly StudentHandleView[];
      readonly handleConflicts: readonly HandleConflictView[];
      readonly isSelf: boolean;
    }
  | { readonly status: "not_found" }
  | {
      readonly status: "denied";
      readonly reason: "unauthenticated" | "forbidden";
      readonly whoCanSee: string;
      readonly backHref: string;
    };

export async function loadAdminStudentDetailPage(
  viewer: Viewer,
  studentId: string,
  deps: LoadStudentsPageDeps = {},
): Promise<StudentDetailPageData> {
  if (!viewer.authenticated) {
    return {
      status: "denied",
      reason: "unauthenticated",
      whoCanSee: "Campus Admins assigned to a campus.",
      backHref: "/login",
    };
  }
  const caGrant = viewer.grants.find((g) => g.role === "campus_admin");
  if (!caGrant || !can(viewer, "students:read", { campusId: caGrant.campusId }).allowed) {
    return {
      status: "denied",
      reason: "forbidden",
      whoCanSee: "Campus Admins assigned to a campus.",
      backHref: viewer.student ? "/app" : "/",
    };
  }
  const scope = await scopeFor(viewer, "students", "read", deps.db ? { db: deps.db } : {});
  try {
    const detail = await getStudentDetail(scope, studentId, deps.db);
    const [activity, batches, handles, handleConflicts] = await Promise.all([
      listStudentActivity(scope, studentId, deps.db),
      listCampusBatchesWithSections(scope, detail.student.campusId, deps.db),
      listStudentHandles(scope, studentId, deps.db),
      listHandleConflicts(scope, studentId, deps.db),
    ]);
    return {
      status: "ok",
      audience: scope.audience,
      detail,
      activity,
      batches,
      transferTargets: [],
      handles,
      handleConflicts,
      isSelf: viewer.student?.id === detail.student.id,
    };
  } catch (error) {
    if (error instanceof NotFoundError) {
      return { status: "not_found" };
    }
    throw error;
  }
}

export async function loadHqStudentDetailPage(
  viewer: Viewer,
  studentId: string,
  deps: LoadStudentsPageDeps = {},
): Promise<StudentDetailPageData> {
  if (!viewer.authenticated) {
    return {
      status: "denied",
      reason: "unauthenticated",
      whoCanSee: "Mirai HQ Super Admins.",
      backHref: "/login",
    };
  }
  if (!can(viewer, "tenancy:manage").allowed) {
    const hasCa = viewer.grants.some((g) => g.role === "campus_admin");
    return {
      status: "denied",
      reason: "forbidden",
      whoCanSee: "Mirai HQ Super Admins.",
      backHref: hasCa ? "/admin" : viewer.student ? "/app" : "/",
    };
  }
  const scope = await scopeFor(viewer, "students", "read", deps.db ? { db: deps.db } : {});
  try {
    const detail = await getStudentDetail(scope, studentId, deps.db);
    const [activity, batches, transferTargets, handles, handleConflicts] = await Promise.all([
      listStudentActivity(scope, studentId, deps.db),
      listCampusBatchesWithSections(scope, detail.student.campusId, deps.db),
      listTransferTargets(scope, detail.student.campusId, deps.db),
      listStudentHandles(scope, studentId, deps.db),
      listHandleConflicts(scope, studentId, deps.db),
    ]);
    return {
      status: "ok",
      audience: scope.audience,
      detail,
      activity,
      batches,
      transferTargets,
      handles,
      handleConflicts,
      isSelf: viewer.student?.id === detail.student.id,
    };
  } catch (error) {
    if (error instanceof NotFoundError) {
      return { status: "not_found" };
    }
    throw error;
  }
}
