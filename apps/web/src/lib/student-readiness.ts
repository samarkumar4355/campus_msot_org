import { scopeFor, type AuthenticatedViewer } from "@campus-msot/core/authz";
import { getOwnMemberContext } from "@campus-msot/core/dal";
import { getOwnNotifications } from "@campus-msot/core/notifications";
import { getOwnStudentReadiness, getOwnStudentSnapshotHistory } from "@campus-msot/core/scoring";
import { listOwnWork } from "@campus-msot/core/work";

export async function loadStudentDashboard(viewer: AuthenticatedViewer) {
  const readinessScope = await scopeFor(viewer, "readiness", "read", { studentContext: true });
  const profileScope = await scopeFor(viewer, "profile", "read");
  const [readiness, snapshots, context, work, notifications] = await Promise.all([
    getOwnStudentReadiness(viewer, readinessScope),
    getOwnStudentSnapshotHistory(viewer, readinessScope),
    getOwnMemberContext(readinessScope),
    listOwnWork(profileScope),
    getOwnNotifications(profileScope),
  ]);
  return { readiness, snapshots, context, work, notifications: notifications.items.slice(0, 5) };
}
