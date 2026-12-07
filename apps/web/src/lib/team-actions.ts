"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";

import { handOverPresidencyAction, removeCampusAccessAction } from "@campus-msot/core/community";

import type { FormState } from "@/lib/form-state";

import { submitForm } from "@/lib/hq-form";

// President handover and remove-access on /admin/team (campus manager zone).
const handOverForm = z.object({
  studentId: z.uuid("Choose a student."),
  note: z.string().trim().max(500).optional(),
});
const removeForm = z.object({
  grantId: z.uuid(),
  reason: z.string().trim().min(3, "Give a short reason.").max(500),
});

export async function handOverFormAction(_prev: FormState, form: FormData): Promise<FormState> {
  return submitForm(
    handOverForm,
    form,
    async ({ studentId, note }) => {
      const result = await handOverPresidencyAction(
        { studentId, note: note ?? null },
        { headers: await headers() },
      );
      revalidatePath("/admin/team");
      return result;
    },
    { successPath: () => "/admin/team?saved=handover", reauthNext: "/admin/team" },
  );
}

export async function removeAccessFormAction(_prev: FormState, form: FormData): Promise<FormState> {
  return submitForm(
    removeForm,
    form,
    async (input) => {
      const result = await removeCampusAccessAction(input, { headers: await headers() });
      revalidatePath("/admin/team");
      return result;
    },
    { successPath: () => "/admin/team?saved=removed", reauthNext: "/admin/team" },
  );
}
