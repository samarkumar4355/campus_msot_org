import { getAcademicRecord, type AcademicRecordView } from "@campus-msot/core/academics";
import { scopeFor, type AuthenticatedViewer } from "@campus-msot/core/authz";
import {
  getOwnMemberPreview,
  getOwnProfileSnapshot,
  type DalExecutor,
  type MemberPreview,
  type OwnProfileSnapshot,
} from "@campus-msot/core/dal";
import { getOwnManualStats, type OwnManualStatsItem } from "@campus-msot/core/manual-stats";
import { getCodeforcesCard, type CodeforcesCardData } from "@campus-msot/core/sync";

export interface ProfilePageData {
  readonly academic: AcademicRecordView | null;
  readonly codeforces: CodeforcesCardData;
  readonly snapshot: OwnProfileSnapshot;
  readonly preview: MemberPreview;
  readonly manualStats: readonly OwnManualStatsItem[];
}

export async function loadProfilePage(
  viewer: AuthenticatedViewer,
  db?: DalExecutor,
): Promise<ProfilePageData> {
  const scope = await scopeFor(viewer, "profile", "read", db ? { db } : {});
  const snapshot = await getOwnProfileSnapshot(scope, db);
  const preview = await getOwnMemberPreview(scope, db);
  const codeforces = await getCodeforcesCard(scope, snapshot.studentId, db);
  const manualStats = await getOwnManualStats(scope, db);
  const academic = await getAcademicRecord(scope, snapshot.studentId, db);
  return { snapshot, preview, codeforces, manualStats, academic };
}
