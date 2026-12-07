import {
  ForbiddenError,
  NotFoundError,
  scopeFor,
  type AuthenticatedViewer,
} from "@campus-msot/core/authz";
import {
  getStudentMemberProfile,
  type DalExecutor,
  type StudentMemberProfile,
} from "@campus-msot/core/dal";

export type StudentMemberProfileLoadResult =
  | { readonly kind: "ok"; readonly profile: StudentMemberProfile }
  | { readonly kind: "not_found" }
  | { readonly kind: "forbidden"; readonly message: string };

export async function loadStudentMemberProfile(
  viewer: AuthenticatedViewer,
  slug: string,
  db?: DalExecutor,
): Promise<StudentMemberProfileLoadResult> {
  try {
    const scope = await scopeFor(viewer, "directory", "read", {
      studentContext: true,
      ...(db ? { db } : {}),
    });
    const profile = await getStudentMemberProfile(scope, slug, db);
    return { kind: "ok", profile };
  } catch (error) {
    if (error instanceof NotFoundError) {
      return { kind: "not_found" };
    }
    if (error instanceof ForbiddenError) {
      return { kind: "forbidden", message: error.message };
    }
    throw error;
  }
}
