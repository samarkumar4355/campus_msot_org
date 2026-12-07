"use server";

import { headers } from "next/headers";

import { FreshAuthRequiredError } from "@campus-msot/core/auth";
import { ForbiddenError, NotFoundError, ValidationError } from "@campus-msot/core/authz";
import { createSnapshotAction, hideSnapshotAction } from "@campus-msot/core/scoring";

function failure(error: unknown): { ok: false; message: string; reauth: boolean } {
  if (error instanceof FreshAuthRequiredError)
    return { ok: false, message: error.message, reauth: true };
  if (
    error instanceof ForbiddenError ||
    error instanceof NotFoundError ||
    error instanceof ValidationError
  )
    return { ok: false, message: error.message, reauth: false };
  throw error;
}

export async function createSnapshot(input: unknown) {
  try {
    return {
      ok: true as const,
      data: await createSnapshotAction(input, { headers: await headers() }),
    };
  } catch (error) {
    return failure(error);
  }
}

export async function hideSnapshot(input: unknown) {
  try {
    return {
      ok: true as const,
      data: await hideSnapshotAction(input, { headers: await headers() }),
    };
  } catch (error) {
    return failure(error);
  }
}
