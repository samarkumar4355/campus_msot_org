import { scopeFor, type AuthenticatedViewer } from "@campus-msot/core/authz";
import {
  getOwnMemberPreview,
  getOwnProfileSnapshot,
  type DalExecutor,
  type MemberPreview,
  type OwnProfileSnapshot,
} from "@campus-msot/core/dal";

export interface OnboardingPageData {
  readonly snapshot: OwnProfileSnapshot;
  /** "How others see you" through the `members` projector, without and with the resume opt-in. */
  readonly preview: MemberPreview;
  readonly previewWithResume: MemberPreview;
}

/** Own-profile data for the onboarding wizard (the `profile` scope works while incomplete). */
export async function loadOnboardingPage(
  viewer: AuthenticatedViewer,
  db?: DalExecutor,
): Promise<OnboardingPageData> {
  const scope = await scopeFor(viewer, "profile", "read", db ? { db } : {});
  const snapshot = await getOwnProfileSnapshot(scope, db);
  const preview = await getOwnMemberPreview(scope, db, { shareResumeWithMembers: false });
  const previewWithResume = await getOwnMemberPreview(scope, db, { shareResumeWithMembers: true });
  return { snapshot, preview, previewWithResume };
}
