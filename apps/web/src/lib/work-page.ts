import { z } from "zod";

import { NotFoundError, scopeFor, type AuthenticatedViewer } from "@campus-msot/core/authz";
import { getWorkItem, listOwnWork, workContentSchema } from "@campus-msot/core/work";

import type { DalExecutor } from "@campus-msot/core/dal";

const summarySchema = z.object({
  id: z.uuid(),
  title: z.string(),
  kind: z.enum([
    "project",
    "achievement",
    "certificate",
    "hackathon",
    "oss_evidence",
    "oss_program",
  ]),
  status: z.enum(["draft", "pending", "rejected", "verified", "correction_pending"]),
  version: z.number(),
  updatedAt: z.date(),
  supersedesId: z.uuid().nullable(),
});
export type OwnWorkSummary = z.infer<typeof summarySchema>;
export async function loadOwnWork(viewer: AuthenticatedViewer, db?: DalExecutor) {
  const scope = await scopeFor(viewer, "profile", "read", db ? { db } : {});
  return (await listOwnWork(scope, db)).map((item) => summarySchema.parse(item));
}
export async function loadOwnWorkItem(viewer: AuthenticatedViewer, id: string, db?: DalExecutor) {
  if (!z.uuid().safeParse(id).success) throw new NotFoundError();
  const scope = await scopeFor(viewer, "profile", "read", db ? { db } : {});
  const view = await getWorkItem(scope, id, db);
  return {
    item: summarySchema.parse(view.item),
    content: workContentSchema.parse({
      kind: view.item.kind,
      title: view.item.title,
      details: view.details,
    }),
    reviews: view.reviews.map((review) => ({
      reason: review.studentReason,
      rating: review.mentorRating,
      decidedAt: review.decidedAt,
      decision: review.decision,
    })),
  };
}
