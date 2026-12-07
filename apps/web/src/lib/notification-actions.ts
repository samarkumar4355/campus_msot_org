"use server";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";

import { markNotificationReadAction } from "@campus-msot/core/notifications";

import { submitForm } from "./hq-form";

import type { FormState } from "./form-state";

export async function markNotificationReadFormAction(
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  const clean = new FormData();
  for (const [key, value] of form) if (!key.startsWith("$ACTION_")) clean.append(key, value);
  return submitForm(
    z.strictObject({ id: z.uuid() }),
    clean,
    async (input) => {
      const result = await markNotificationReadAction(input, { headers: await headers() });
      revalidatePath("/app", "layout");
      return result;
    },
    { successPath: () => "/app/notifications" },
  );
}
