"use server";

// HQ campus structure (Prompt 7.2; plan.md §11.1, §6.6, §19.2). Every mutation is a Super Admin-only
// `webAction` (can("tenancy:manage") + scopeFor("tenancy", "write")) and is audited as campus.*,
// session.*, batch.* or section.*. The `*FormAction` functions adapt FormData for useActionState.
import { z } from "zod";

import {
  createBatch,
  createCampus,
  createSection,
  createSession,
  deleteSection,
  renameSection,
  setBatchYear,
  setCampusStatus,
  setCurrentSession,
  updateBatch,
  updateCampus,
  updateSession,
  type CampusStatus,
} from "@campus-msot/core/dal";

import type { FormState } from "@/lib/form-state";
import type { ActionHandlerArgs } from "@campus-msot/core/authz";

import { webAction } from "@/lib/action";
import {
  intField,
  isoDate,
  optionalInt,
  optionalText,
  optionalUuid,
  requiredText,
} from "@/lib/form-schemas";
import { submitForm } from "@/lib/hq-form";
import { hqTenancyPolicy, type HqPolicyContext } from "@/lib/hq-policy";

/** Annotated handler args keep `TResult` inferred from the handler, not from the audit callbacks. */
type HqArgs<S extends z.ZodType> = ActionHandlerArgs<z.output<S>, HqPolicyContext>;

const campusPath = (slug: string, query = "") => `/hq/campuses/${encodeURIComponent(slug)}${query}`;

// ── Campus ──────────────────────────────────────────────────────────────────────────────────────

const campusFields = {
  name: requiredText(120, "Enter the campus name."),
  slug: z
    .string({ error: "Enter a slug." })
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9-]{2,40}$/, "Use 2–40 lower-case letters, digits or hyphens."),
  displayLabel: optionalText(120),
  city: optionalText(80),
  state: optionalText(80),
  description: optionalText(2000),
  status: z.enum(["active", "inactive"], { error: "Choose active or inactive." }),
};

const createCampusSchema = z.object(campusFields);

export const createCampusAction = webAction(
  {
    key: "campus.create",
    module: "tenancy",
    policy: hqTenancyPolicy,
    audit: {
      action: "campus.create",
      entityType: "campus",
      entityId: ({ result }) => result.id,
      campusId: ({ result }) => result.id,
      after: ({ result }) => result,
    },
  },
  createCampusSchema,
  ({ input, tx }: HqArgs<typeof createCampusSchema>) => createCampus(tx, input),
);

export async function createCampusFormAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  return submitForm(createCampusSchema, formData, (data) => createCampusAction(data), {
    successPath: (campus) => campusPath(campus.slug, "?saved=created"),
  });
}

const updateCampusSchema = z.object({ campusId: z.uuid(), ...campusFields });

export const updateCampusAction = webAction(
  {
    key: "campus.update",
    module: "tenancy",
    policy: hqTenancyPolicy,
    audit: {
      action: "campus.update",
      entityType: "campus",
      entityId: ({ input }) => input.campusId,
      campusId: ({ input }) => input.campusId,
      before: ({ result }) => result.before,
      after: ({ result }) => result.after,
    },
  },
  updateCampusSchema,
  ({ input, tx }: HqArgs<typeof updateCampusSchema>) => {
    const { campusId, ...fields } = input;
    return updateCampus(tx, campusId, fields);
  },
);

export async function updateCampusFormAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  return submitForm(updateCampusSchema, formData, (data) => updateCampusAction(data), {
    successPath: (result) => campusPath(result.after.slug, "?saved=details"),
  });
}

const campusStatusSchema = z.object({ campusId: z.uuid() });

function campusStatusAction(key: string, auditAction: string, status: CampusStatus) {
  return webAction(
    {
      key,
      module: "tenancy",
      policy: hqTenancyPolicy,
      audit: {
        action: auditAction,
        entityType: "campus",
        entityId: ({ input }) => input.campusId,
        campusId: ({ input }) => input.campusId,
        before: ({ result }) => ({ status: result.before.status }),
        after: ({ result }) => ({ status: result.after.status }),
        meta: ({ result }) => (result.blockers ? { checked: result.blockers } : undefined),
      },
    },
    campusStatusSchema,
    ({ input, tx }: HqArgs<typeof campusStatusSchema>) =>
      setCampusStatus(tx, input.campusId, status),
  );
}

export const activateCampusAction = campusStatusAction(
  "campus.activate",
  "campus.activate",
  "active",
);
export const deactivateCampusAction = campusStatusAction(
  "campus.deactivate",
  "campus.deactivate",
  "inactive",
);
export const archiveCampusAction = campusStatusAction(
  "campus.archive",
  "campus.archive",
  "archived",
);
export const restoreCampusAction = campusStatusAction(
  "campus.restore",
  "campus.restore",
  "inactive",
);

const STATUS_ACTIONS = {
  activate: activateCampusAction,
  deactivate: deactivateCampusAction,
  archive: archiveCampusAction,
  restore: restoreCampusAction,
} as const;

const campusStatusFormSchema = z.object({
  campusId: z.uuid(),
  intent: z.enum(["activate", "deactivate", "archive", "restore"]),
});

export async function campusStatusFormAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  return submitForm(
    campusStatusFormSchema,
    formData,
    (data) => STATUS_ACTIONS[data.intent]({ campusId: data.campusId }),
    { successPath: (result) => campusPath(result.after.slug, `?saved=status`) },
  );
}

// ── Academic sessions (global) ──────────────────────────────────────────────────────────────────

const sessionFields = {
  label: z
    .string({ error: "Enter a label such as 2027-28." })
    .trim()
    .regex(/^\d{4}-\d{2}$/, "Use the form 2027-28."),
  startsOn: isoDate("Enter a start date."),
  endsOn: isoDate("Enter an end date."),
};

const sessionSchema = z.object(sessionFields);
const createSessionSchema = sessionSchema.extend({ returnSlug: z.string().trim().max(40) });

export const createSessionAction = webAction(
  {
    key: "session.create",
    module: "tenancy",
    policy: hqTenancyPolicy,
    audit: {
      action: "session.create",
      entityType: "academic_session",
      entityId: ({ result }) => result.id,
      campusId: () => null,
      after: ({ result }) => result,
    },
  },
  sessionSchema,
  ({ input, tx }: HqArgs<typeof sessionSchema>) => createSession(tx, input),
);

export async function createSessionFormAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  return submitForm(
    createSessionSchema,
    formData,
    async ({ returnSlug, ...data }) => ({ returnSlug, session: await createSessionAction(data) }),
    { successPath: (r) => campusPath(r.returnSlug, "?tab=sessions&saved=session") },
  );
}

const updateSessionSchema = z.object({ sessionId: z.uuid(), ...sessionFields });

export const updateSessionAction = webAction(
  {
    key: "session.update",
    module: "tenancy",
    policy: hqTenancyPolicy,
    audit: {
      action: "session.update",
      entityType: "academic_session",
      entityId: ({ input }) => input.sessionId,
      campusId: () => null,
      before: ({ result }) => result.before,
      after: ({ result }) => result.after,
    },
  },
  updateSessionSchema,
  ({ input, tx }: HqArgs<typeof updateSessionSchema>) => {
    const { sessionId, ...fields } = input;
    return updateSession(tx, sessionId, fields);
  },
);

export async function updateSessionFormAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  return submitForm(
    updateSessionSchema.extend({ returnSlug: z.string().trim().max(40) }),
    formData,
    async ({ returnSlug, ...data }) => ({ returnSlug, result: await updateSessionAction(data) }),
    { successPath: (r) => campusPath(r.returnSlug, "?tab=sessions&saved=session") },
  );
}

const setCurrentSessionSchema = z.object({
  sessionId: z.uuid(),
  rows: z
    .array(z.object({ batchId: z.uuid(), yearOfStudy: z.number().int().min(1).max(6) }))
    .max(500),
});

export const setCurrentSessionAction = webAction(
  {
    key: "session.set_current",
    module: "tenancy",
    policy: hqTenancyPolicy,
    audit: {
      action: "session.set_current",
      entityType: "academic_session",
      entityId: ({ input }) => input.sessionId,
      campusId: () => null,
      before: ({ result }) => ({ currentSessionId: result.previousSessionId }),
      after: ({ input }) => ({ currentSessionId: input.sessionId }),
      meta: ({ result }) => ({ yearRows: result.applied }),
    },
  },
  setCurrentSessionSchema,
  ({ input, tx }: HqArgs<typeof setCurrentSessionSchema>) =>
    setCurrentSession(tx, input.sessionId, input.rows),
);

/**
 * Confirmation form for "mark current": `include` lists the ticked batch ids and `year:<batchId>`
 * holds each (editable) proposed year. Only ticked rows are written.
 */
export async function setCurrentSessionFormAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const included = formData.getAll("include").filter((v): v is string => typeof v === "string");
  const rows = included.map((batchId) => ({
    batchId,
    yearOfStudy: Number(formData.get(`year:${batchId}`)),
  }));
  const shaped = new FormData();
  const text = (name: string) => {
    const value = formData.get(name);
    return typeof value === "string" ? value : "";
  };
  shaped.set("sessionId", text("sessionId"));
  shaped.set("returnSlug", text("returnSlug"));
  const schema = z.object({ sessionId: z.uuid(), returnSlug: z.string().trim().max(40) });
  const invalid = rows.find(
    (r) => !Number.isInteger(r.yearOfStudy) || r.yearOfStudy < 1 || r.yearOfStudy > 6,
  );
  if (invalid) {
    return {
      status: "error",
      message: "Each selected batch needs a year of study between 1 and 6.",
      fieldErrors: { [`year:${invalid.batchId}`]: ["Enter a year between 1 and 6."] },
      values: {},
    };
  }
  return submitForm(
    schema,
    shaped,
    async ({ sessionId, returnSlug }) => ({
      returnSlug,
      result: await setCurrentSessionAction({ sessionId, rows }),
    }),
    { successPath: (r) => campusPath(r.returnSlug, "?tab=sessions&saved=current") },
  );
}

// ── Batches and the year map ────────────────────────────────────────────────────────────────────

const batchFields = {
  startYear: intField(2000, 2100, "Enter a start year between 2000 and 2100."),
  endYear: intField(2001, 2106, "Enter an end year after the start year."),
  programId: optionalUuid("Choose a program from the list."),
  label: optionalText(40),
  status: z.enum(["active", "graduated", "archived"], { error: "Choose a status." }),
};

const createBatchSchema = z.object({ campusId: z.uuid(), ...batchFields });

export const createBatchAction = webAction(
  {
    key: "batch.create",
    module: "tenancy",
    policy: hqTenancyPolicy,
    audit: {
      action: "batch.create",
      entityType: "batch",
      entityId: ({ result }) => result.id,
      campusId: ({ input }) => input.campusId,
      after: ({ result }) => result,
    },
  },
  createBatchSchema,
  ({ input, tx }: HqArgs<typeof createBatchSchema>) => {
    const { campusId, ...fields } = input;
    return createBatch(tx, campusId, fields);
  },
);

export async function createBatchFormAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  return submitForm(
    createBatchSchema.extend({ returnSlug: z.string().trim().max(40) }),
    formData,
    async ({ returnSlug, ...data }) => ({ returnSlug, batch: await createBatchAction(data) }),
    { successPath: (r) => campusPath(r.returnSlug, "?tab=batches&saved=batch") },
  );
}

const updateBatchSchema = z.object({ batchId: z.uuid(), ...batchFields });

export const updateBatchAction = webAction(
  {
    key: "batch.update",
    module: "tenancy",
    policy: hqTenancyPolicy,
    audit: {
      action: "batch.update",
      entityType: "batch",
      entityId: ({ input }) => input.batchId,
      campusId: ({ result }) => result.after.campusId,
      before: ({ result }) => result.before,
      after: ({ result }) => result.after,
    },
  },
  updateBatchSchema,
  ({ input, tx }: HqArgs<typeof updateBatchSchema>) => {
    const { batchId, ...fields } = input;
    return updateBatch(tx, batchId, fields);
  },
);

export async function updateBatchFormAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  return submitForm(
    updateBatchSchema.extend({ returnSlug: z.string().trim().max(40) }),
    formData,
    async ({ returnSlug, ...data }) => ({ returnSlug, result: await updateBatchAction(data) }),
    { successPath: (r) => campusPath(r.returnSlug, "?tab=batches&saved=batch") },
  );
}

const setBatchYearSchema = z.object({
  batchId: z.uuid("Choose a batch."),
  sessionId: z.uuid("Choose a session."),
  yearOfStudy: optionalInt(1, 6, "Enter a year between 1 and 6, or leave it empty to clear."),
});

export const setBatchYearAction = webAction(
  {
    key: "batch.year_set",
    module: "tenancy",
    policy: hqTenancyPolicy,
    audit: {
      action: "batch.year_set",
      entityType: "batch_session_year",
      entityId: ({ input }) => `${input.batchId}:${input.sessionId}`,
      campusId: ({ result }) => result.campusId,
      before: ({ result }) => ({ yearOfStudy: result.before }),
      after: ({ result }) => ({ yearOfStudy: result.after }),
    },
  },
  setBatchYearSchema,
  ({ input, tx }: HqArgs<typeof setBatchYearSchema>) => setBatchYear(tx, input),
);

export async function setBatchYearFormAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  return submitForm(
    setBatchYearSchema.extend({ returnSlug: z.string().trim().max(40) }),
    formData,
    async ({ returnSlug, ...data }) => ({ returnSlug, result: await setBatchYearAction(data) }),
    { successPath: (r) => campusPath(r.returnSlug, "?tab=year-map&saved=year") },
  );
}

// ── Sections ────────────────────────────────────────────────────────────────────────────────────

const sectionCode = z
  .string({ error: "Enter a section code." })
  .trim()
  .min(1, "Enter a section code.")
  .max(16, "Use at most 16 characters.");

const createSectionSchema = z.object({
  campusId: z.uuid(),
  batchId: z.uuid("Choose a batch."),
  code: sectionCode,
});

export const createSectionAction = webAction(
  {
    key: "section.create",
    module: "tenancy",
    policy: hqTenancyPolicy,
    audit: {
      action: "section.create",
      entityType: "section",
      entityId: ({ result }) => result.id,
      campusId: ({ result }) => result.campusId,
      after: ({ result }) => result,
    },
  },
  createSectionSchema,
  ({ input, tx }: HqArgs<typeof createSectionSchema>) => createSection(tx, input),
);

export async function createSectionFormAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  return submitForm(
    createSectionSchema.extend({ returnSlug: z.string().trim().max(40) }),
    formData,
    async ({ returnSlug, ...data }) => ({ returnSlug, section: await createSectionAction(data) }),
    { successPath: (r) => campusPath(r.returnSlug, "?tab=sections&saved=section") },
  );
}

const renameSectionSchema = z.object({ sectionId: z.uuid(), code: sectionCode });

export const renameSectionAction = webAction(
  {
    key: "section.rename",
    module: "tenancy",
    policy: hqTenancyPolicy,
    audit: {
      action: "section.rename",
      entityType: "section",
      entityId: ({ input }) => input.sectionId,
      campusId: ({ result }) => result.after.campusId,
      before: ({ result }) => ({ code: result.before.code }),
      after: ({ result }) => ({ code: result.after.code }),
    },
  },
  renameSectionSchema,
  ({ input, tx }: HqArgs<typeof renameSectionSchema>) =>
    renameSection(tx, input.sectionId, input.code),
);

export async function renameSectionFormAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  return submitForm(
    renameSectionSchema.extend({ returnSlug: z.string().trim().max(40) }),
    formData,
    async ({ returnSlug, ...data }) => ({ returnSlug, result: await renameSectionAction(data) }),
    { successPath: (r) => campusPath(r.returnSlug, "?tab=sections&saved=section") },
  );
}

const deleteSectionSchema = z.object({ sectionId: z.uuid() });

export const deleteSectionAction = webAction(
  {
    key: "section.delete",
    module: "tenancy",
    policy: hqTenancyPolicy,
    audit: {
      action: "section.delete",
      entityType: "section",
      entityId: ({ input }) => input.sectionId,
      campusId: ({ result }) => result.campusId,
      before: ({ result }) => result,
    },
  },
  deleteSectionSchema,
  ({ input, tx }: HqArgs<typeof deleteSectionSchema>) => deleteSection(tx, input.sectionId),
);

export async function deleteSectionFormAction(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  return submitForm(
    deleteSectionSchema.extend({ returnSlug: z.string().trim().max(40) }),
    formData,
    async ({ returnSlug, ...data }) => ({ returnSlug, result: await deleteSectionAction(data) }),
    { successPath: (r) => campusPath(r.returnSlug, "?tab=sections&saved=section-deleted") },
  );
}
