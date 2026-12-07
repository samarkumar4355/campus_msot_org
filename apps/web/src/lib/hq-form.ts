import { redirect } from "next/navigation";

import { FreshAuthRequiredError } from "@campus-msot/core/auth";
import { ForbiddenError, NotFoundError, ValidationError } from "@campus-msot/core/authz";
import { RuleViolationError } from "@campus-msot/core/dal";

import type { z } from "zod";

import { formDataToObject, parseForm, type FieldErrors, type FormState } from "@/lib/form-state";

const ALWAYS_REDACT = new Set([
  "password",
  "newPassword",
  "currentPassword",
  "confirmPassword",
  "token",
  "code",
]);

function echoValues(formData: FormData, redact: readonly string[]): Record<string, string> {
  const skip = new Set([...ALWAYS_REDACT, ...redact]);
  const values: Record<string, string> = {};
  for (const [key, value] of Object.entries(formDataToObject(formData))) {
    if (!skip.has(key) && typeof value === "string" && !key.startsWith("$ACTION"))
      values[key] = value;
  }
  return values;
}

function errorState(
  message: string,
  formData: FormData,
  redact: readonly string[],
  fieldErrors: FieldErrors = {},
): FormState {
  return { status: "error", message, fieldErrors, values: echoValues(formData, redact) };
}

export interface SubmitOptions<R> {
  /** Where to go after success (redirect). */
  readonly successPath: (result: R) => string;
  /** Path to return to after `/reauth` when the action needs fresh authentication. */
  readonly reauthNext?: string;
  readonly redact?: readonly string[];
  /**
   * Turn an expected "refused" result (returned, not thrown, so its side effects commit; e.g. a
   * handle conflict flag) into a form error instead of redirecting.
   */
  readonly resultError?: (
    result: R,
  ) => { readonly message: string; readonly fieldErrors?: FieldErrors } | null;
}

/**
 * Shared FormData → Server Action runner for HQ forms: Zod parse (field errors), run the
 * `webAction`, map expected failures to a FormState (rule violations, server validation, stale ids),
 * send stale sessions to `/reauth`, and redirect on success. Authorization failures still throw.
 */
export async function submitForm<S extends z.ZodType, R>(
  schema: S,
  formData: FormData,
  run: (data: z.output<S>) => Promise<R>,
  options: SubmitOptions<NoInfer<R>>,
): Promise<FormState> {
  const redact = options.redact ?? [];
  const parsed = parseForm(schema, formData, { redact });
  if (!parsed.ok) return parsed.state;

  let result: R;
  try {
    result = await run(parsed.data);
  } catch (error) {
    if (error instanceof FreshAuthRequiredError) {
      const next = options.reauthNext ?? "/hq";
      redirect(`/reauth?next=${encodeURIComponent(next)}`);
    }
    if (error instanceof RuleViolationError) {
      return errorState(
        error.message,
        formData,
        redact,
        error.field ? { [error.field]: [error.message] } : {},
      );
    }
    if (error instanceof ValidationError) {
      const fieldErrors: FieldErrors = {};
      for (const issue of error.issues) (fieldErrors[issue.path] ??= []).push(issue.message);
      return errorState("Please correct the highlighted fields.", formData, redact, fieldErrors);
    }
    if (error instanceof NotFoundError) {
      return errorState(`${error.message} Reload the page and try again.`, formData, redact);
    }
    if (error instanceof ForbiddenError) {
      return errorState(error.message, formData, redact);
    }
    throw error;
  }
  const refused = options.resultError?.(result);
  if (refused) return errorState(refused.message, formData, redact, refused.fieldErrors ?? {});
  redirect(options.successPath(result));
}
