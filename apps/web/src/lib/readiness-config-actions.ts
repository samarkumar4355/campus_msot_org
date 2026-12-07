"use server";

import { headers } from "next/headers";

import { FreshAuthRequiredError } from "@campus-msot/core/auth";
import { ForbiddenError, NotFoundError, ValidationError } from "@campus-msot/core/authz";
import {
  activateScoringConfigAction,
  duplicateScoringConfigAction,
  getScoringPreviewJobAction,
  previewScoringConfigAction,
  requestFullScoringPreviewAction,
  saveScoringConfigDraftAction,
} from "@campus-msot/core/scoring";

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
export async function duplicateScoringConfig(input: unknown) {
  try {
    return {
      ok: true as const,
      data: await duplicateScoringConfigAction(input, { headers: await headers() }),
    };
  } catch (error) {
    return failure(error);
  }
}
export async function saveScoringConfigDraft(input: unknown) {
  try {
    return {
      ok: true as const,
      data: await saveScoringConfigDraftAction(input, { headers: await headers() }),
    };
  } catch (error) {
    return failure(error);
  }
}
export async function activateScoringConfig(input: unknown) {
  try {
    return {
      ok: true as const,
      data: await activateScoringConfigAction(input, { headers: await headers() }),
    };
  } catch (error) {
    return failure(error);
  }
}
export async function previewScoringDraft(input: unknown) {
  try {
    return {
      ok: true as const,
      data: await previewScoringConfigAction(input, { headers: await headers() }),
    };
  } catch (error) {
    return failure(error);
  }
}
export async function requestFullScoringPreview(input: unknown) {
  try {
    return {
      ok: true as const,
      data: await requestFullScoringPreviewAction(input, { headers: await headers() }),
    };
  } catch (error) {
    return failure(error);
  }
}
export async function getScoringPreviewJob(input: unknown) {
  try {
    return {
      ok: true as const,
      data: await getScoringPreviewJobAction(input, { headers: await headers() }),
    };
  } catch (error) {
    return failure(error);
  }
}
