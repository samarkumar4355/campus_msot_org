"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";

import { ForbiddenError, NotFoundError, ValidationError } from "@campus-msot/core/authz";
import {
  createWorkDraftAction,
  submitNewWork,
  editWorkAction,
  requestWorkCorrectionAction,
  submitWorkAction,
  withdrawWorkAction,
  deleteWorkAction,
  workTargetSchema,
} from "@campus-msot/core/work";

import { decodeWorkForm, WorkFormError } from "./work-form";

import type { FieldErrors, FormState } from "./form-state";

export async function saveWorkFormAction(_previous: FormState, form: FormData): Promise<FormState> {
  let destination: string;
  try {
    const { intent, values, content } = decodeWorkForm(form);
    const deps = { headers: await headers() };
    if (intent === "create" || intent === "create_submit") {
      const result = await (intent === "create"
        ? createWorkDraftAction(content, deps)
        : submitNewWork(content, deps));
      destination = `/app/me/work/${result.id}?saved=1`;
    } else {
      const target = workTargetSchema.parse({ id: values.id, version: Number(values.version) });
      const result =
        intent === "edit"
          ? await editWorkAction({ ...target, content }, deps)
          : intent === "correction"
            ? await requestWorkCorrectionAction({ ...target, content }, deps)
            : intent === "submit"
              ? await submitWorkAction(target, deps)
              : intent === "withdraw"
                ? await withdrawWorkAction(target, deps)
                : await deleteWorkAction(target, deps);
      destination =
        intent === "delete" ? "/app/me/work?deleted=1" : `/app/me/work/${result.id}?saved=1`;
    }
  } catch (error) {
    if (!(
      error instanceof z.ZodError ||
      error instanceof WorkFormError ||
      error instanceof ValidationError ||
      error instanceof ForbiddenError ||
      error instanceof NotFoundError
    ))
      throw error;
    const fieldErrors: FieldErrors = {};
    const issues =
      error instanceof z.ZodError
        ? error.issues.map((issue) => ({
            path: String(issue.path[0] === "details" ? issue.path[1] : (issue.path[0] ?? "_form")),
            message: issue.message,
          }))
        : error instanceof ValidationError
          ? error.issues
          : [];
    for (const issue of issues) (fieldErrors[issue.path] ??= []).push(issue.message);
    const values: Record<string, string> = {};
    for (const [key, value] of form)
      if (!key.startsWith("$ACTION_") && typeof value === "string") values[key] = value;
    if (values.kind === "project") values.hasRealUsers ??= "false";
    return {
      status: "error",
      message: issues.length ? "Please correct the highlighted fields." : error.message,
      fieldErrors,
      values,
    };
  }
  revalidatePath("/app/me/work", "layout");
  redirect(destination);
}
