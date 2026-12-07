import { eq } from "drizzle-orm";
import { z } from "zod";

import { schema, withTransaction, type Executor } from "@campus-msot/db";

import { writeAudit } from "../audit";
import { getSetting } from "../settings";

import type { JobDefinition } from "../jobs";

const DAY_MS = 86_400_000;
const lifecycleJobSchema = z.strictObject({ kind: z.literal("opportunity_lifecycle") });
export type OpportunityLifecycleStatus =
  (typeof schema.opportunity.$inferSelect)["lifecycleStatus"];

export function deriveOpportunityLifecycle(
  opensAt: Date | null,
  deadlineAt: Date | null,
  now: Date,
  closingSoonDays: number,
): OpportunityLifecycleStatus {
  if (deadlineAt && now.getTime() > deadlineAt.getTime()) return "closed";
  if (opensAt && now.getTime() < opensAt.getTime()) return "upcoming";
  if (deadlineAt && deadlineAt.getTime() - now.getTime() <= closingSoonDays * DAY_MS)
    return "closing_soon";
  return "open";
}

export interface OpportunityLifecycleResult {
  readonly changed: number;
  readonly archived: number;
  readonly flaggedForReview: number;
}

/** Recompute published listing state at the supplied instant; safe to rerun for the same hour. */
export async function runOpportunityLifecycle(
  db: Executor,
  now = new Date(),
): Promise<OpportunityLifecycleResult> {
  return withTransaction(db, async (tx) => {
    const closingSoonDays = await getSetting(tx, "opportunities.closingSoonDays");
    const autoArchiveDays = await getSetting(tx, "opportunities.autoArchiveDays");
    const listings = await tx
      .select()
      .from(schema.opportunity)
      .where(eq(schema.opportunity.publishStatus, "published"))
      .for("update");
    let changed = 0;
    let archived = 0;
    let flaggedForReview = 0;
    for (const listing of listings) {
      const lifecycleStatus = deriveOpportunityLifecycle(
        listing.opensAt,
        listing.deadlineAt,
        now,
        closingSoonDays,
      );
      const shouldArchive =
        listing.deadlineAt !== null &&
        now.getTime() >= listing.deadlineAt.getTime() + autoArchiveDays * DAY_MS;
      const publishStatus = shouldArchive ? "archived" : "published";
      const needsReview =
        !shouldArchive &&
        listing.deadlineAt === null &&
        now.getTime() >= listing.createdAt.getTime() + 60 * DAY_MS;
      if (needsReview && !listing.needsReview) flaggedForReview += 1;
      if (
        listing.lifecycleStatus === lifecycleStatus &&
        listing.publishStatus === publishStatus &&
        listing.needsReview === needsReview
      )
        continue;
      const [updated] = await tx
        .update(schema.opportunity)
        .set({ lifecycleStatus, publishStatus, needsReview })
        .where(eq(schema.opportunity.id, listing.id))
        .returning();
      if (!updated) throw new Error("Opportunity lifecycle update returned no row.");
      changed += 1;
      if (shouldArchive) {
        archived += 1;
        await writeAudit(
          {
            actor: { kind: "system", label: "opportunity.lifecycle" },
            action: "opportunity.auto_archive",
            entityType: "opportunity",
            entityId: listing.id,
            campusId: listing.ownerCampusId,
            before: {
              publishStatus: listing.publishStatus,
              lifecycleStatus: listing.lifecycleStatus,
            },
            after: { publishStatus, lifecycleStatus },
          },
          tx,
        );
      }
    }
    return { changed, archived, flaggedForReview };
  });
}

export const opportunityLifecycleJob: JobDefinition<z.output<typeof lifecycleJobSchema>> = {
  name: "opportunity.lifecycle",
  schema: lifecycleJobSchema,
  singletonKey: () => "opportunity.lifecycle",
  schedule: { cron: "0 * * * *", data: { kind: "opportunity_lifecycle" } },
  handler: async (_data, context) => ({ ...(await runOpportunityLifecycle(context.db)) }),
};
