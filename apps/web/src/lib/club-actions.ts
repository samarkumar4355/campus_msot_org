"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";

import { ForbiddenError, NotFoundError, ValidationError } from "@campus-msot/core/authz";
import {
  createClubAction,
  deleteClubAction,
  joinClubAction,
  leaveClubAction,
  updateClubAction,
} from "@campus-msot/core/clubs";

export interface ClubActionResult {
  readonly ok: boolean;
  readonly id?: string;
  readonly message?: string;
}

async function respond(run: () => Promise<{ id?: string }>): Promise<ClubActionResult> {
  try {
    const result = await run();
    revalidatePath("/admin/clubs");
    revalidatePath("/hq/clubs");
    revalidatePath("/app/clubs");
    return { ok: true, ...(result.id ? { id: result.id } : {}) };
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

export async function createClub(input: unknown): Promise<ClubActionResult> {
  return respond(async () => createClubAction(input, { headers: await headers() }));
}

export async function updateClub(input: unknown): Promise<ClubActionResult> {
  return respond(async () => updateClubAction(input, { headers: await headers() }));
}

export async function deleteClub(input: unknown): Promise<ClubActionResult> {
  return respond(async () => deleteClubAction(input, { headers: await headers() }));
}

export async function joinClub(input: unknown): Promise<ClubActionResult> {
  return respond(async () => {
    const res = await joinClubAction(input, { headers: await headers() });
    return { id: res.clubId };
  });
}

export async function leaveClub(input: unknown): Promise<ClubActionResult> {
  return respond(async () => {
    const res = await leaveClubAction(input, { headers: await headers() });
    return { id: res.clubId };
  });
}
