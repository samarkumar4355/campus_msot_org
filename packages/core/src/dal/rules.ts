// Business-rule violations raised by DAL mutations (Phase 7+). They carry a message written for the
// person using the form, and optionally the form field it belongs to. Web form actions turn them into
// a FormState error; they are never authorization failures (those are `ForbiddenError`).

export class RuleViolationError extends Error {
  override name = "RuleViolationError";
  constructor(
    message: string,
    /** Form field the message belongs to (e.g. "slug"), or undefined for a form-level message. */
    readonly field?: string,
    /** Machine-readable code for tests and audit meta, e.g. "campus_archive_blocked". */
    readonly code?: string,
  ) {
    super(message);
  }
}

export interface PgErrorInfo {
  readonly code: string;
  readonly constraint: string | undefined;
}

/** Find the PostgreSQL error (SQLSTATE + constraint) in a possibly Drizzle-wrapped error chain. */
export function pgErrorInfo(error: unknown): PgErrorInfo | undefined {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current; depth++) {
    if (typeof current !== "object" || current === null) break;
    const candidate = current as { code?: unknown; constraint?: unknown; cause?: unknown };
    if (typeof candidate.code === "string" && /^[0-9A-Z]{5}$/.test(candidate.code)) {
      return {
        code: candidate.code,
        constraint: typeof candidate.constraint === "string" ? candidate.constraint : undefined,
      };
    }
    current = candidate.cause;
  }
  return undefined;
}

/**
 * Run `fn`; if it fails with a PostgreSQL constraint listed in `messages`, throw the matching
 * {@link RuleViolationError} instead. Pre-checks catch the common cases with a clear message; this
 * covers races between the check and the write.
 */
export async function mapConstraintErrors<T>(
  fn: () => Promise<T>,
  messages: Readonly<Record<string, { message: string; field?: string; code?: string }>>,
): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    const info = pgErrorInfo(error);
    const mapped = info?.constraint ? messages[info.constraint] : undefined;
    if (mapped) throw new RuleViolationError(mapped.message, mapped.field, mapped.code);
    throw error;
  }
}
