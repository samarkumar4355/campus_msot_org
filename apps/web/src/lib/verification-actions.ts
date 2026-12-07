"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";

import {
  can,
  ForbiddenError,
  NotFoundError,
  ValidationError,
  getViewer,
  scopeFor,
} from "@campus-msot/core/authz";
import {
  previewWorkImpact,
  scoringAsOfDate,
  type WorkImpactPreview,
} from "@campus-msot/core/scoring";
import { getQueueItemKind, getVerificationDetail } from "@campus-msot/core/verification";

import type { FormState } from "./form-state";

export type ReviewFormState =
  FormState | { status: "preview"; impact: WorkImpactPreview; values: Record<string, string> };

const formSchema = z.strictObject({
  zone: z.enum(["admin", "hq"]),
  kind: z.string().regex(/^[a-z_]+$/),
  id: z.uuid(),
  version: z.coerce.number().int().positive(),
  decision: z.enum(["verified", "rejected", "preview"]),
  studentReason: z
    .string()
    .transform((value) => value.trim() || undefined)
    .optional(),
  privateNote: z
    .string()
    .transform((value) => value.trim() || undefined)
    .optional(),
});
export async function reviewQueueFormAction(
  _previous: ReviewFormState,
  form: FormData,
): Promise<ReviewFormState> {
  let destination: string;
  try {
    const values: Record<string, string> = {};
    for (const [key, value] of form) {
      if (key.startsWith("$ACTION_")) continue;
      if (typeof value !== "string" || Object.hasOwn(values, key))
        throw new ValidationError("Expected one text value per field.");
      values[key] = value;
    }
    const baseKeys = Object.keys(formSchema.shape);
    const { zone, kind, ...input } = formSchema.parse(
      Object.fromEntries(Object.entries(values).filter(([key]) => baseKeys.includes(key))),
    );
    const hdrs = await headers();
    const viewer = await getViewer({ headers: hdrs });
    const scope = await scopeFor(viewer, "work_items", "read");
    const detail = await getVerificationDetail(scope, kind, input.id);
    const adapter = getQueueItemKind(kind);
    const controls = adapter.reviewControls(detail);
    if (
      Object.keys(values).some(
        (key) => !baseKeys.includes(key) && !controls.some((control) => control.name === key),
      )
    )
      throw new ValidationError("Unexpected review field.");
    const decisionFields: Record<string, string | number | boolean | undefined> = {};
    for (const control of controls) {
      const raw = values[control.name];
      if (control.type === "checkbox") {
        if (raw !== undefined && raw !== "on") throw new ValidationError("Invalid confirmation.");
        decisionFields[control.name] = raw === "on";
      } else if (control.type === "rating")
        decisionFields[control.name] = raw ? Number(raw) : undefined;
      else decisionFields[control.name] = raw;
    }
    if (input.decision === "preview") {
      if (kind === "platform_stats") throw new ValidationError("No work-item impact to preview.");
      if (
        !can(viewer, "work_items:verify", {
          studentId: detail.item.studentId,
          campusId: detail.item.campusId,
        }).allowed
      )
        throw new ForbiddenError("Review access denied.");
      if (!["pending", "correction_pending"].includes(detail.item.status))
        throw new ValidationError("This item is no longer awaiting review.");
      const impact = await previewWorkImpact(
        { ...decisionFields, ...input, decision: "verified" },
        scoringAsOfDate(new Date()),
      );
      return { status: "preview", impact, values };
    }
    await adapter.decisionHandler({ ...decisionFields, ...input }, { headers: hdrs });
    destination = `/${zone}/verification?item=${input.id}&itemKind=${kind}&saved=1`;
  } catch (error) {
    if (!(
      error instanceof z.ZodError ||
      error instanceof ValidationError ||
      error instanceof ForbiddenError ||
      error instanceof NotFoundError
    ))
      throw error;
    return {
      status: "error",
      message:
        error instanceof z.ZodError
          ? error.issues.map((issue) => issue.message).join(" ")
          : error instanceof ValidationError && error.issues.length
            ? error.issues.map((issue) => issue.message).join(" ")
            : error.message,
      fieldErrors: {},
      values: Object.fromEntries(
        [...form].filter(
          (entry): entry is [string, string] =>
            !entry[0].startsWith("$ACTION_") && typeof entry[1] === "string",
        ),
      ),
    };
  }
  for (const path of [
    "/admin/verification",
    "/hq/verification",
    "/admin/students",
    "/hq/students",
    "/app",
  ])
    revalidatePath(path, "layout");
  redirect(destination);
}
