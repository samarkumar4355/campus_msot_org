"use server";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";

import { academicHistoryAction, saveAcademicGridAction } from "@campus-msot/core/academics";
import { FreshAuthRequiredError } from "@campus-msot/core/auth";
import { ForbiddenError, NotFoundError, ValidationError } from "@campus-msot/core/authz";

export async function saveAcademicGrid(
  input: unknown,
): Promise<{ ok: true; changedCells: number } | { ok: false; message: string; reauth: boolean }> {
  try {
    const result = await saveAcademicGridAction(input, { headers: await headers() });
    revalidatePath("/admin/academics");
    return { ok: true, changedCells: result.changedCells };
  } catch (error) {
    if (error instanceof FreshAuthRequiredError)
      return { ok: false, message: error.message, reauth: true };
    if (
      error instanceof ValidationError ||
      error instanceof NotFoundError ||
      error instanceof ForbiddenError
    )
      return { ok: false, message: error.message, reauth: false };
    throw error;
  }
}
export async function loadAcademicHistory(studentId: string) {
  return academicHistoryAction({ studentId }, { headers: await headers() });
}
