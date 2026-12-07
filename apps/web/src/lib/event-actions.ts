"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";

import { ForbiddenError, NotFoundError, ValidationError } from "@campus-msot/core/authz";
import { createEventAction, deleteEventAction, updateEventAction } from "@campus-msot/core/events";

export interface EventActionResult {
  readonly ok: boolean;
  readonly id?: string;
  readonly message?: string;
}

async function respond(run: () => Promise<{ id: string }>): Promise<EventActionResult> {
  try {
    const result = await run();
    revalidatePath("/admin/events");
    revalidatePath("/hq/events");
    revalidatePath("/app/events");
    revalidatePath("/events");
    revalidatePath("/sitemap.xml");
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

export async function createEvent(input: unknown): Promise<EventActionResult> {
  return respond(async () => createEventAction(input, { headers: await headers() }));
}

export async function updateEvent(input: unknown): Promise<EventActionResult> {
  return respond(async () => updateEventAction(input, { headers: await headers() }));
}

export async function deleteEvent(input: unknown): Promise<EventActionResult> {
  return respond(async () => deleteEventAction(input, { headers: await headers() }));
}
