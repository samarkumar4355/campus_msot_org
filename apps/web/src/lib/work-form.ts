import { z } from "zod";

import { workContentSchema } from "@campus-msot/core/work";

import { isWorkKind, WORK_FIELDS } from "./work-fields";

export const workIntentSchema = z.enum([
  "create",
  "create_submit",
  "edit",
  "correction",
  "submit",
  "withdraw",
  "delete",
]);
export type WorkIntent = z.infer<typeof workIntentSchema>;
export class WorkFormError extends Error {}
export function decodeWorkForm(form: FormData) {
  const values: Record<string, string> = {};
  for (const [key, value] of form) {
    if (key.startsWith("$ACTION_")) continue;
    if (typeof value !== "string" || Object.hasOwn(values, key))
      throw new WorkFormError(
        "Only one text value per field is allowed. File uploads are not supported.",
      );
    values[key] = value;
  }
  const intent = workIntentSchema.parse(values.intent);
  const hasContent = ["create", "create_submit", "edit", "correction"].includes(intent);
  const kind = values.kind;
  if (hasContent && !isWorkKind(kind)) throw new WorkFormError("Choose a supported work kind.");
  const fields = hasContent && isWorkKind(kind) ? WORK_FIELDS[kind] : [];
  const allowed = new Set([
    "intent",
    "id",
    "version",
    ...(hasContent ? ["kind", "title", ...fields.map((f) => f.name)] : []),
  ]);
  if (Object.keys(values).some((key) => !allowed.has(key)))
    throw new WorkFormError("Unexpected form field. Reload and try again.");
  const details: Record<string, unknown> = {};
  for (const field of fields) {
    const value = values[field.name] ?? "";
    if (field.type === "checkbox") {
      if (value !== "" && value !== "true") throw new WorkFormError("Invalid checkbox value.");
      details[field.name] = value === "true";
    } else if (field.type === "tags")
      details[field.name] = value
        .split(",")
        .map((v) => v.trim())
        .filter(Boolean);
    else if (field.type === "team")
      details[field.name] = value
        .split("\n")
        .filter((v) => v.trim())
        .map((line) => {
          const parts = line.split("|");
          return { name: parts.length === 2 ? parts[0]?.trim() : "", role: parts[1]?.trim() ?? "" };
        });
    else if (field.type === "number")
      details[field.name] = value.trim() === "" ? undefined : Number(value);
    else details[field.name] = field.optional && !value.trim() ? null : value;
  }
  return {
    intent,
    values,
    content: hasContent
      ? workContentSchema.parse({ kind, title: values.title, details })
      : undefined,
  };
}
