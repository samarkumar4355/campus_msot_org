// @campus-msot/db: Drizzle schema, connection pools, migrations and seed entry points.
// Internal package: the authorization layer (Phase 5) wraps data access with Scope.
// Migration and reset tooling is NOT exported here (it reads the migrations folder from disk, which
// the Next.js bundle cannot include); scripts and tests import it from "@campus-msot/db/migrate".
export { closeDb, createDb, createPool, getDb, schema } from "./client";
export type { Database, Executor, PoolOptions } from "./client";
export type { OssPolicyRules, PrDisqualifyReason } from "./schema/github";
export {
  OPPORTUNITY_CATEGORIES,
  OPPORTUNITY_SUBCATEGORIES,
  OPPORTUNITY_MODES,
  OPPORTUNITY_PERIODS,
  OPPORTUNITY_GENDERS,
  OPPORTUNITY_STATUSES,
} from "./schema/opportunities";
export { EVENT_CATEGORIES, EVENT_VISIBILITIES } from "./schema/events";
export { CLUB_CATEGORIES, CLUB_MEMBER_ROLES, type ClubMentor } from "./schema/clubs";
export {
  PRODUCT_CATEGORIES,
  PRODUCT_REPORT_REASONS,
  PRODUCT_STAGES,
  type ProductCategory,
  type ProductReportReason,
  type ProductStage,
  type ProductStatus,
} from "./schema/products";
export { newId } from "./id";
export { JOBS_SCHEMA, JOB_QUEUES, JOB_RETRY_POLICY } from "./job-config";
export {
  assertLocalDisposableDatabase,
  describeDatabaseUrl,
  parseDatabaseUrl,
  UnsafeDatabaseError,
} from "./url";
export { type Transaction, type TransactionOptions, withTransaction } from "./tx";
export {
  assertCampusScope,
  campusCondition,
  type CampusScope,
  countCampusStudents,
  getCampusStudent,
  listCampusBatches,
  listCampusSections,
  listCampusStudents,
  MAX_PAGE_SIZE,
  MissingCampusScopeError,
  type StudentListParams,
} from "./scoped";
