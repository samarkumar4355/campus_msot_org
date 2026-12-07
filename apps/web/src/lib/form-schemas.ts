import { z } from "zod";

/**
 * Zod field helpers for FormData-backed Server Actions. Each schema's output is also a valid input,
 * because form actions parse FormData with the schema and the `action()` wrapper parses the result
 * again (strict). Empty strings become `null` for optional fields.
 */

function emptyToNull(value: unknown): unknown {
  if (value === undefined) return null;
  if (typeof value === "string" && value.trim() === "") return null;
  return value;
}

export function requiredText(max: number, requiredMessage: string) {
  return z
    .string({ error: requiredMessage })
    .trim()
    .min(1, requiredMessage)
    .max(max, `Use at most ${max} characters.`);
}

export function optionalText(max: number) {
  return z.preprocess(
    emptyToNull,
    z.string().trim().max(max, `Use at most ${max} characters.`).nullable(),
  );
}

/** HTML checkbox: "on" when ticked, absent otherwise. */
export const checkbox = z.preprocess(
  (value) => value === true || value === "on" || value === "true",
  z.boolean(),
);

export function intField(min: number, max: number, message: string) {
  return z.preprocess(
    (value) =>
      typeof value === "string" ? (value.trim() === "" ? undefined : Number(value)) : value,
    z.number({ error: message }).int(message).min(min, message).max(max, message),
  );
}

export function optionalInt(min: number, max: number, message: string) {
  return z.preprocess(
    (value) => {
      const v = emptyToNull(value);
      return typeof v === "string" ? Number(v) : v;
    },
    z.number({ error: message }).int(message).min(min, message).max(max, message).nullable(),
  );
}

export function optionalUuid(message: string) {
  return z.preprocess(emptyToNull, z.uuid(message).nullable());
}

export const isoDate = (message: string) => z.iso.date(message);
