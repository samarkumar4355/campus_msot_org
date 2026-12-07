"use server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";

import { ForbiddenError, ValidationError } from "@campus-msot/core/authz";
import {
  uploadAcademicImportAction,
  confirmAcademicImportAction,
  ImportFileRejectionError,
  MAX_IMPORT_BYTES,
} from "@campus-msot/core/imports";

import type { FormState } from "@/lib/form-state";

import { submitForm } from "@/lib/hq-form";

export async function uploadAcademicImportForm(
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  const fail = (message: string): FormState => ({
    status: "error",
    message,
    fieldErrors: {},
    values: {},
  });
  const file = form.get("file");
  if (!(file instanceof File) || !/\.csv$/i.test(file.name) || !file.size)
    return fail("Choose a UTF-8 .csv file.");
  if (file.size > MAX_IMPORT_BYTES) return fail("Maximum CSV size is 2 MB.");
  let jobId: string;
  try {
    const result = await uploadAcademicImportAction(
      {
        campusId: form.get("campusId"),
        options: {
          batchId: form.get("batchId"),
          sessionId: form.get("sessionId"),
        },
        fileName: file.name,
        bytes: new Uint8Array(await file.arrayBuffer()),
      },
      { headers: await headers() },
    );
    jobId = result.jobId;
  } catch (error) {
    if (
      error instanceof ImportFileRejectionError ||
      error instanceof ValidationError ||
      error instanceof ForbiddenError
    )
      return fail(error.message);
    throw error;
  }
  redirect(`/admin/imports/${jobId}`);
}
export async function confirmAcademicImportForm(
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  const rawJobId = form.get("jobId");
  const jobId = typeof rawJobId === "string" ? rawJobId : "";
  return submitForm(
    z.object({ jobId: z.uuid() }),
    form,
    async (input) => confirmAcademicImportAction(input, { headers: await headers() }),
    {
      successPath: (r) => `/admin/imports/${r.jobId}?saved=${r.outcome}`,
      reauthNext: `/admin/imports/${jobId}`,
    },
  );
}
