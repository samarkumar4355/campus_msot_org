import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { MfaRequiredError } from "@campus-msot/core/auth";
import {
  can,
  getViewer,
  scopeFor,
  type AuthenticatedViewer,
  type Scope,
  type Viewer,
} from "@campus-msot/core/authz";
import { listActivePublicCampuses } from "@campus-msot/core/dal";

import { decideMemberGate } from "@/lib/member-gate";
import { buildLoginRedirectPath } from "@/lib/routes";

export async function getRequestPathname(fallback: string): Promise<string> {
  const hdrs = await headers();
  return hdrs.get("x-pathname") ?? fallback;
}

/**
 * Resolve the current {@link Viewer} on the server. If a Super Admin has not enrolled TOTP yet,
 * redirects immediately to `/mfa/setup`.
 */
export async function getServerViewer(): Promise<Viewer> {
  const hdrs = await headers();
  try {
    return await getViewer({ headers: hdrs });
  } catch (error) {
    if (error instanceof MfaRequiredError) {
      redirect("/mfa/setup");
    }
    throw error;
  }
}

export type ZoneCheckResult<T> =
  | { readonly allowed: true; readonly data: T }
  | { readonly allowed: false; readonly whoCanSee: string; readonly backHref: string };

/**
 * The member layout checks identity only. Pages apply their own profile gate using a fixed route,
 * and member DAL scopes enforce completion independently.
 */
export async function checkMemberIdentity(
  pathname: string,
): Promise<ZoneCheckResult<{ viewer: AuthenticatedViewer }>> {
  const viewer = await getServerViewer();
  if (!viewer.authenticated) {
    redirect(buildLoginRedirectPath(pathname));
  }

  if (!can(viewer, "profile:read_own", { studentId: viewer.student?.id }).allowed) {
    return {
      allowed: false,
      whoCanSee: "Active, verified Mirai students.",
      backHref: "/",
    };
  }
  return { allowed: true, data: { viewer } };
}

/** Pages pass their route explicitly: forwarded Server Action requests may retain x-pathname. */
export async function checkMemberZoneAccess(
  pathname: string,
): Promise<ZoneCheckResult<{ viewer: AuthenticatedViewer }>> {
  const access = await checkMemberIdentity(pathname);
  if (!access.allowed) return access;
  const gate = decideMemberGate(access.data.viewer, pathname);
  if (gate.kind === "redirect") redirect(gate.to);
  return access;
}

/** Guard `/admin`: requires an active `campus_admin` grant and loads the assigned campus label via DAL. */
export async function checkAdminZoneAccess(): Promise<
  ZoneCheckResult<{ viewer: AuthenticatedViewer; campusName: string; scope: Scope }>
> {
  const pathname = await getRequestPathname("/admin");
  const viewer = await getServerViewer();
  if (!viewer.authenticated) {
    redirect(buildLoginRedirectPath(pathname));
  }

  const caGrant = viewer.grants.find((g) => g.role === "campus_admin");
  if (!caGrant) {
    return {
      allowed: false,
      whoCanSee: "Campus Admins assigned to a campus.",
      backHref: viewer.student ? "/app" : "/",
    };
  }

  const decision = can(viewer, "students:read", { campusId: caGrant.campusId });
  if (!decision.allowed) {
    return {
      allowed: false,
      whoCanSee: "Campus Admins assigned to a campus.",
      backHref: viewer.student ? "/app" : "/",
    };
  }

  const scope = await scopeFor(viewer, "students", "read");
  const campuses = await listActivePublicCampuses(scope);
  const campusName = campuses[0]?.displayLabel ?? campuses[0]?.name ?? "Assigned campus";

  return { allowed: true, data: { viewer, campusName, scope } };
}

/** Guard `/hq`: requires an active `super_admin` grant with TOTP MFA satisfied. */
export async function checkHqZoneAccess(): Promise<
  ZoneCheckResult<{ viewer: AuthenticatedViewer; scope: Scope }>
> {
  const pathname = await getRequestPathname("/hq");
  const viewer = await getServerViewer();
  if (!viewer.authenticated) {
    redirect(buildLoginRedirectPath(pathname));
  }

  const decision = can(viewer, "tenancy:manage");
  if (!decision.allowed) {
    const hasCa = viewer.grants.some((g) => g.role === "campus_admin");
    return {
      allowed: false,
      whoCanSee: "Mirai HQ Super Admins.",
      backHref: hasCa ? "/admin" : viewer.student ? "/app" : "/",
    };
  }

  const scope = await scopeFor(viewer, "tenancy", "read");
  return { allowed: true, data: { viewer, scope } };
}
