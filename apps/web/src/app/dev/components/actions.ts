"use server";

import { z } from "zod";

import { safeExternalUrlSchema } from "@campus-msot/core/url";

import { devRoutesEnabled } from "@/lib/dev-routes";
import { parseForm, type FormState } from "@/lib/form-state";

const schema = z.object({
  name: z.string().trim().min(2, "Enter at least 2 characters."),
  email: z
    .email("Enter a valid email address.")
    .refine((v) => v.endsWith(".test"), "DEV SAMPLE accepts only reserved .test addresses."),
  website: z.union([z.literal(""), safeExternalUrlSchema]),
  bio: z.string().max(200, "Keep it under 200 characters."),
  campus: z.enum(["a", "b", "c"], "Choose a campus."),
  visibility: z.enum(["members", "campus", "private"], "Choose who can see your profile."),
  consent: z.literal("on", "Confirm that this is sample data."),
});

/** Demonstrates the server-action form pattern. Validates only; nothing is stored. */
export async function submitSampleForm(_prev: FormState, formData: FormData): Promise<FormState> {
  // Server actions are reachable endpoints even when the page is not, so guard here too.
  if (!devRoutesEnabled()) {
    return { status: "error", message: "Not available.", fieldErrors: {}, values: {} };
  }
  await Promise.resolve();
  const parsed = parseForm(schema, formData);
  if (!parsed.ok) return parsed.state;
  return { status: "success", message: "DEV SAMPLE: the form is valid. Nothing was saved." };
}
