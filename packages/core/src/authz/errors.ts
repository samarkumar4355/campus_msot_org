import { FreshAuthRequiredError } from "../auth/fresh-auth";
import { MfaRequiredError } from "../auth/mfa";

export type AuthzHttpStatus = 401 | 403 | 404 | 409 | 422;

export type AuthzErrorCode =
  "UNAUTHENTICATED" | "FORBIDDEN" | "NOT_FOUND" | "PROFILE_INCOMPLETE" | "VALIDATION_ERROR";

export const AUTHZ_ERROR_HTTP_STATUS: Readonly<Record<AuthzErrorCode, AuthzHttpStatus>> = {
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  PROFILE_INCOMPLETE: 409,
  VALIDATION_ERROR: 422,
};

export interface ValidationIssue {
  path: string;
  message: string;
}

export abstract class AuthzError extends Error {
  abstract readonly code: AuthzErrorCode;
  abstract readonly status: AuthzHttpStatus;
}

export class UnauthenticatedError extends AuthzError {
  override name = "UnauthenticatedError";
  readonly code = "UNAUTHENTICATED" as const;
  readonly status = AUTHZ_ERROR_HTTP_STATUS.UNAUTHENTICATED;

  constructor(message = "Authentication is required.") {
    super(message);
  }
}

export class ForbiddenError extends AuthzError {
  override name = "ForbiddenError";
  readonly code = "FORBIDDEN" as const;
  readonly status = AUTHZ_ERROR_HTTP_STATUS.FORBIDDEN;
  readonly reason: string | undefined;

  constructor(message = "You do not have permission to perform this action.", reason?: string) {
    super(message);
    this.reason = reason;
  }
}

export class NotFoundError extends AuthzError {
  override name = "NotFoundError";
  readonly code = "NOT_FOUND" as const;
  readonly status = AUTHZ_ERROR_HTTP_STATUS.NOT_FOUND;

  constructor(message = "The requested resource was not found.") {
    super(message);
  }
}

export class ProfileIncompleteError extends AuthzError {
  override name = "ProfileIncompleteError";
  readonly code = "PROFILE_INCOMPLETE" as const;
  readonly status = AUTHZ_ERROR_HTTP_STATUS.PROFILE_INCOMPLETE;
  readonly redirectTo = "/app/onboarding" as const;

  constructor(message = "Complete your required profile fields before continuing.") {
    super(message);
  }
}

export class ValidationError extends AuthzError {
  override name = "ValidationError";
  readonly code = "VALIDATION_ERROR" as const;
  readonly status = AUTHZ_ERROR_HTTP_STATUS.VALIDATION_ERROR;
  readonly issues: readonly ValidationIssue[];

  constructor(
    message = "The provided input failed validation.",
    issues: readonly ValidationIssue[] = [],
  ) {
    super(message);
    this.issues = issues;
  }
}

export {
  UnauthenticatedError as Unauthenticated,
  ForbiddenError as Forbidden,
  NotFoundError as NotFound,
  ProfileIncompleteError as ProfileIncomplete,
};

export function isAuthzError(error: unknown): error is AuthzError {
  return error instanceof AuthzError;
}

/** Map any authz/auth error to its HTTP status code (defaults to 500 for unknown errors). */
export function toAuthzHttpStatus(error: unknown): number {
  if (error instanceof AuthzError) return error.status;
  if (error instanceof MfaRequiredError || error instanceof FreshAuthRequiredError) return 403;
  return 500;
}
