// Test-only exports for @campus-msot/core/authz/testing. Kept separate from runtime exports
// so @campus-msot/db/test-harness and fixture seeders stay out of application bundles while
// letting apps/web/test/* run integration tests without importing @campus-msot/db directly.
import { withRollback as dbWithRollback, type Executor } from "@campus-msot/db/test-harness";

export { schema } from "@campus-msot/db";
export type { Executor, Transaction } from "@campus-msot/db";
export { makeCampus, makeStudent, makeUser } from "@campus-msot/db/test-fixtures";
export {
  AUTHZ_FIXTURE_IDS,
  AUTHZ_FIXTURE_PASSWORD,
  seedAuthzFixtures,
  type AuthzFixtureEntry,
  type AuthzFixtureId,
  type AuthzFixtureSet,
} from "./matrix-fixtures";
export {
  assertNoForbiddenKeys,
  findForbiddenKeys,
  tamper,
  tamperBody,
  tamperFormData,
  tamperPath,
  tamperQuery,
  tamperRequest,
  type PathReplacement,
  type TamperTargetOverrides,
} from "./tamper";

export function withAuthzRollback<T>(fn: (tx: Executor) => Promise<T>): Promise<T> {
  return dbWithRollback(fn);
}
