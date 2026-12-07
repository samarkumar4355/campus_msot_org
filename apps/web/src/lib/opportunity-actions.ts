"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";

import { ForbiddenError, NotFoundError, ValidationError } from "@campus-msot/core/authz";
import {
  createOpportunityAction,
  deleteOpportunityAction,
  setOpportunityStatusAction,
  updateOpportunityAction,
} from "@campus-msot/core/opportunities";

export interface OpportunityActionResult {
  readonly ok: boolean;
  readonly id?: string;
  readonly message?: string;
}
async function respond(run: () => Promise<{ id: string }>): Promise<OpportunityActionResult> {
  try {
    const result = await run();
    revalidatePath("/admin/opportunities");
    revalidatePath("/hq/opportunities");
    return { ok: true, id: result.id };
  } catch (error) {
    if (
      error instanceof ForbiddenError ||
      error instanceof NotFoundError ||
      error instanceof ValidationError
    )
      return { ok: false, message: error.message };
    throw error;
  }
}
export async function createOpportunity(input: unknown): Promise<OpportunityActionResult> {
  return respond(async () => createOpportunityAction(input, { headers: await headers() }));
}
export async function updateOpportunity(input: unknown): Promise<OpportunityActionResult> {
  return respond(async () => updateOpportunityAction(input, { headers: await headers() }));
}
export async function setOpportunityStatus(input: unknown): Promise<OpportunityActionResult> {
  return respond(async () => setOpportunityStatusAction(input, { headers: await headers() }));
}
export async function deleteOpportunity(input: unknown): Promise<OpportunityActionResult> {
  return respond(async () => deleteOpportunityAction(input, { headers: await headers() }));
}
