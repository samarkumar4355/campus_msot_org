"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";

import { ForbiddenError, NotFoundError, ValidationError } from "@campus-msot/core/authz";
import {
  createLandingCardAction,
  deleteLandingCardAction,
  updateLandingCardAction,
} from "@campus-msot/core/landing";

export interface LandingActionResult {
  readonly ok: boolean;
  readonly id?: string;
  readonly message?: string;
}

async function respond(run: () => Promise<{ id: string }>): Promise<LandingActionResult> {
  try {
    const result = await run();
    revalidatePath("/hq/settings/landing");
    revalidatePath("/");
    return { ok: true, id: result.id };
  } catch (error) {
    if (
      error instanceof ForbiddenError ||
      error instanceof NotFoundError ||
      error instanceof ValidationError
    ) {
      return { ok: false, message: error.message };
    }
    throw error;
  }
}

export async function createLandingCard(input: unknown): Promise<LandingActionResult> {
  return respond(async () => createLandingCardAction(input, { headers: await headers() }));
}

export async function updateLandingCard(input: unknown): Promise<LandingActionResult> {
  return respond(async () => updateLandingCardAction(input, { headers: await headers() }));
}

export async function deleteLandingCard(input: unknown): Promise<LandingActionResult> {
  return respond(async () => deleteLandingCardAction(input, { headers: await headers() }));
}
