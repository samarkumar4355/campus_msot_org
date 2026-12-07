import { ROUTE_MANIFEST } from "@campus-msot/core/authz";

import { isReservedPracticePath } from "./routes";

const reserved = new Set(
  ROUTE_MANIFEST.map((route) => route.pattern.split("/")[1]).filter(Boolean),
);
const direct: Readonly<Record<string, string>> = {
  "/leaderboard": "/app/programming/leetcode",
  "/opportunities": "/app/opportunities",
  "/hackathons": "/app/opportunities/hackathons",
  "/communities": "/practice/roadmaps",
  "/register": "/activate",
};
const hqOnly = [
  "campuses",
  "admins",
  "academics",
  "audit",
  "jobs",
  "settings",
  "readiness/snapshots",
] as const;

export function legacyDestination(pathname: string): string | null {
  if (isReservedPracticePath(pathname)) return null;
  if (direct[pathname]) return direct[pathname];
  const parts = pathname.split("/").filter(Boolean);
  if (parts.some((part) => !/^[A-Za-z0-9_-]+$/.test(part))) return null;
  if (parts[0] === "profile" && parts.length === 2) return `/app/students/${parts[1]}`;
  if (
    hqOnly.some(
      (suffix) => pathname === `/admin/${suffix}` || pathname.startsWith(`/admin/${suffix}/`),
    )
  ) {
    const destination = pathname.replace(/^\/admin\//, "/hq/");
    const targetParts = destination.split("/");
    return ROUTE_MANIFEST.some((route) => {
      const routeParts = route.pattern.split("/");
      return (
        routeParts.length === targetParts.length &&
        routeParts.every(
          (part, index) =>
            part === targetParts[index] || (part.startsWith("[") && Boolean(targetParts[index])),
        )
      );
    })
      ? destination
      : null;
  }
  const campus = parts[0];
  if (
    !campus ||
    reserved.has(campus) ||
    ["api", "_next", "dev", "profile", "blogs"].includes(campus)
  )
    return null;
  if (parts.length === 1) return `/campuses/${campus}`;
  if (
    parts.length === 3 &&
    parts[1] === "leaderboard" &&
    ["leetcode", "codeforces", "codechef"].includes(parts[2]!)
  )
    return `/app/programming/${parts[2]}`;
  if (parts.length === 3 && parts[1] === "clubs") return `/app/clubs/${parts[2]}`;
  return null;
}
