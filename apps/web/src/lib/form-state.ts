import { type z } from "zod";

/**
 * The server-action form contract (Prompt 3.3): actions validate FormData with Zod on the server
 * and return a FormState; the client renders it with `useActionState`. Expected errors are return
 * values, not thrown (Next 16 docs, "Error handling").
 *
 * React resets uncontrolled fields after a form action runs, so an error state echoes the submitted
 * values for `defaultValue`. Keys in `redact` (passwords, tokens) are never echoed.
 */
export type FieldErrors = Record<string, string[]>;

export type FormState =
  | { status: "idle" }
  | { status: "error"; message: string; fieldErrors: FieldErrors; values: Record<string, string> }
  | { status: "success"; message: string };

export const initialFormState: FormState = { status: "idle" };

const DEFAULT_REDACT = ["password", "newPassword", "currentPassword", "token", "code"];

/** FormData → plain object. Repeated keys (checkbox groups) become arrays; files are dropped. */
export function formDataToObject(formData: FormData): Record<string, string | string[]> {
  const result: Record<string, string | string[]> = {};
  for (const key of new Set(formData.keys())) {
    const values = formData.getAll(key).filter((v): v is string => typeof v === "string");
    if (values.length === 0) continue;
    result[key] = values.length === 1 ? (values[0] ?? "") : values;
  }
  return result;
}

export type ParseFormResult<T> = { ok: true; data: T } | { ok: false; state: FormState };

export function parseForm<S extends z.ZodType>(
  schema: S,
  formData: FormData,
  opts: { message?: string; redact?: readonly string[] } = {},
): ParseFormResult<z.output<S>> {
  const raw = formDataToObject(formData);
  const parsed = schema.safeParse(raw);
  if (parsed.success) return { ok: true, data: parsed.data };

  const redact = new Set([...DEFAULT_REDACT, ...(opts.redact ?? [])]);
  const values: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (!redact.has(key) && typeof value === "string") values[key] = value;
  }
  return {
    ok: false,
    state: {
      status: "error",
      message: opts.message ?? "Please correct the highlighted fields.",
      fieldErrors: fieldErrorsFromZod(parsed.error),
      values,
    },
  };
}

/** Zod issues → `{ field: [messages] }`. Form-level issues (empty path) go under `_form`. */
export function fieldErrorsFromZod(error: z.ZodError): FieldErrors {
  const out: FieldErrors = {};
  for (const issue of error.issues) {
    const key = issue.path.length > 0 ? issue.path.map(String).join(".") : "_form";
    (out[key] ??= []).push(issue.message);
  }
  return out;
}

export function fieldError(state: FormState, name: string): string[] | undefined {
  return state.status === "error" ? state.fieldErrors[name] : undefined;
}

export function submittedValue(state: FormState, name: string): string | undefined {
  return state.status === "error" ? state.values[name] : undefined;
}
