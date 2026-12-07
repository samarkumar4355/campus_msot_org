// @campus-msot/core/authz: server-side authorization core (plan.md §4.2–§4.6, §10.2).
// Note: `Scope` is branded with an unexported unique symbol in `./scope.ts`; only `scopeFor()` can
// construct a `Scope`.
export {
  ACTION_REGISTRY,
  action,
  auditActorFromViewer,
  clearRegisteredActionsForTest,
  ensureStrictSchema,
  getRegisteredAction,
  getRegisteredActions,
  parseStrictWithSchema,
  registerAction,
  type ActionConfig,
  type ActionHandlerArgs,
  type ActionRuntimeDeps,
  type AuditSpec,
  type PolicyEvalContext,
  type RegisteredAction,
} from "./action";
export {
  AUTHZ_DENIED_RATE_LIMIT,
  recordAuthzDenied,
  type AuthzDeniedInput,
  type RecordAuthzDeniedOptions,
} from "./audit-denied";
export {
  AUTHZ_ERROR_HTTP_STATUS,
  AuthzError,
  Forbidden,
  ForbiddenError,
  isAuthzError,
  NotFound,
  NotFoundError,
  ProfileIncomplete,
  ProfileIncompleteError,
  toAuthzHttpStatus,
  Unauthenticated,
  UnauthenticatedError,
  ValidationError,
  type AuthzErrorCode,
  type AuthzHttpStatus,
  type ValidationIssue,
} from "./errors";
export {
  allowedKeysFor,
  allRegisteredFields,
  AUDIENCE_RANK,
  clampAudienceToMax,
  effectiveThreshold,
  FIELD_REGISTRY,
  getRegisteredField,
  isFieldAllowed,
  NON_ANONYMOUS_AUDIENCES,
  project,
  validatePrivacyFieldAudiences,
  type EntityKey,
  type FieldAudienceCeiling,
  type FieldDefinition,
  type FieldOverrides,
  type NonAnonymousAudience,
} from "./fields";
export { ACTION_POLICIES, can } from "./policies";
export {
  getRouteManifestKeys,
  ROUTE_MANIFEST,
  type RouteManifestEntry,
  type RouteZone,
} from "./route-manifest";
export {
  routeHandler,
  UnsupportedMediaTypeError,
  verifyJsonContentType,
  verifySameOriginRequest,
  type RouteHandlerArgs,
  type RouteHandlerConfig,
  type RouteHandlerDeps,
  type RoutePolicyEvalContext,
} from "./route-handler";
export {
  campusAdminAudience,
  resolveAudienceForViewer,
  scopeFor,
  type Scope,
  type ScopeForOptions,
  type ScopeSettingsSnapshot,
  type ScopeValue,
} from "./scope";
export type {
  Action,
  AdminTitle,
  AnonymousViewer,
  Audience,
  AuthenticatedViewer,
  Capability,
  Decision,
  DenyReason,
  GrantRole,
  Module,
  ResourceRef,
  ScopeIntent,
  StudentStatus,
  Viewer,
  ViewerGrant,
  ViewerSessionInfo,
  ViewerStudent,
} from "./types";
export {
  ANONYMOUS_VIEWER,
  computeProfileComplete,
  computeProfileCompletionPercent,
  PROF01_FIELD_COUNT,
  getViewer,
  resolveViewerFromSession,
  type GetViewerOptions,
  type ProfileCompletenessInput,
  type ViewerResolutionDeps,
} from "./viewer";
export { auditedRead, auditReadDenial } from "./read-audit";
