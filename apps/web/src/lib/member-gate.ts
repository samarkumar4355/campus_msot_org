import { can, ProfileIncompleteError, type AuthenticatedViewer } from "@campus-msot/core/authz";

/**
 * Member-zone profile gate (Prompt 10.3; plan.md §4.4 layer 2, §6.3). Pure, so the `/app` layout
 * guard and the authorization matrix use exactly the same rule.
 *
 * - Not an active verified student → `deny` (permission page).
 * - Profile incomplete → every `/app` page except onboarding and settings redirects to
 *   `/app/onboarding`.
 * - Profile complete → `/app/onboarding` redirects to `/app` (edits happen in Edit Profile).
 *
 * `/practice` and the public pages are outside `/app` and never reach this gate (AC-AUTH-05).
 */
export type MemberGateDecision =
  | { readonly kind: "allow" }
  | { readonly kind: "deny" }
  | { readonly kind: "redirect"; readonly to: string };

export const ONBOARDING_PATH = new ProfileIncompleteError().redirectTo;
const GATE_EXEMPT_PREFIXES = [ONBOARDING_PATH, "/app/me/settings"] as const;

function matchesPrefix(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

export function decideMemberGate(
  viewer: AuthenticatedViewer,
  pathname: string,
): MemberGateDecision {
  const decision = can(viewer, "profile:read_own", { studentId: viewer.student?.id });
  if (!decision.allowed || !viewer.student) return { kind: "deny" };

  const complete = viewer.student.profileComplete;
  if (matchesPrefix(pathname, ONBOARDING_PATH)) {
    return complete ? { kind: "redirect", to: "/app" } : { kind: "allow" };
  }
  if (!complete && !GATE_EXEMPT_PREFIXES.some((prefix) => matchesPrefix(pathname, prefix))) {
    return { kind: "redirect", to: ONBOARDING_PATH };
  }
  return { kind: "allow" };
}
