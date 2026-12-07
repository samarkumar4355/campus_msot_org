"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";

import {
  blogFieldsSchema,
  createBlogAction,
  createMeetingAction,
  deleteBlogAction,
  deleteMeetingAction,
  meetingFieldsSchema,
  updateBlogAction,
  updateMeetingAction,
} from "@campus-msot/core/community";

import type { FormState } from "@/lib/form-state";

import { submitForm } from "@/lib/hq-form";

// Form handlers for president blogs and the weekly presidents' meeting (campus admin zone).
const blogForm = z.object(blogFieldsSchema.shape);
const blogEditForm = blogForm.extend({ id: z.uuid() });
const meetingForm = z.object(meetingFieldsSchema.shape);
const meetingEditForm = meetingForm.extend({ id: z.uuid() });
const idForm = z.object({ id: z.uuid() });

function refreshBlogs() {
  revalidatePath("/admin/blogs");
  revalidatePath("/campus-blogs", "layout");
}
function refreshMeetings() {
  revalidatePath("/admin/meetings");
  revalidatePath("/hq/meetings");
}

export async function createBlogFormAction(_prev: FormState, form: FormData): Promise<FormState> {
  return submitForm(
    blogForm,
    form,
    async (fields) => {
      const result = await createBlogAction({ fields }, { headers: await headers() });
      refreshBlogs();
      return result;
    },
    { successPath: () => "/admin/blogs?saved=created", reauthNext: "/admin/blogs/new" },
  );
}

export async function updateBlogFormAction(_prev: FormState, form: FormData): Promise<FormState> {
  return submitForm(
    blogEditForm,
    form,
    async ({ id, ...fields }) => {
      const result = await updateBlogAction({ id, fields }, { headers: await headers() });
      refreshBlogs();
      return result;
    },
    { successPath: () => "/admin/blogs?saved=updated", reauthNext: "/admin/blogs" },
  );
}

export async function deleteBlogFormAction(_prev: FormState, form: FormData): Promise<FormState> {
  return submitForm(
    idForm,
    form,
    async (input) => {
      const result = await deleteBlogAction(input, { headers: await headers() });
      refreshBlogs();
      return result;
    },
    { successPath: () => "/admin/blogs?saved=deleted", reauthNext: "/admin/blogs" },
  );
}

export async function createMeetingFormAction(
  _prev: FormState,
  form: FormData,
): Promise<FormState> {
  return submitForm(
    meetingForm,
    form,
    async (fields) => {
      const result = await createMeetingAction({ fields }, { headers: await headers() });
      refreshMeetings();
      return result;
    },
    { successPath: () => "/admin/meetings?saved=created", reauthNext: "/admin/meetings" },
  );
}

export async function updateMeetingFormAction(
  _prev: FormState,
  form: FormData,
): Promise<FormState> {
  return submitForm(
    meetingEditForm,
    form,
    async ({ id, ...fields }) => {
      const result = await updateMeetingAction({ id, fields }, { headers: await headers() });
      refreshMeetings();
      return result;
    },
    { successPath: () => "/admin/meetings?saved=updated", reauthNext: "/admin/meetings" },
  );
}

export async function deleteMeetingFormAction(
  _prev: FormState,
  form: FormData,
): Promise<FormState> {
  return submitForm(
    idForm,
    form,
    async (input) => {
      const result = await deleteMeetingAction(input, { headers: await headers() });
      refreshMeetings();
      return result;
    },
    { successPath: () => "/admin/meetings?saved=deleted", reauthNext: "/admin/meetings" },
  );
}
