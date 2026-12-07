import { and, eq } from "drizzle-orm";

import { getDb, schema, type Executor } from "@campus-msot/db";

import { NotFoundError, ValidationError } from "../authz";
import { reviewWorkSchema, type WorkReviewInput } from "../work/input";
import { computeReadiness } from "./engine";
import { loadScoringInputs } from "./preview-inputs";
import { getActiveScoringConfig } from "./store";

import type { ReadinessArea, ReadinessCategory, ScoringInputs } from "./types";

export interface WorkImpactPreview {
  readonly area: ReadinessArea | null;
  readonly areaLabel: string | null;
  readonly areaBefore: number | null;
  readonly areaAfter: number | null;
  readonly areaDelta: number;
  readonly totalBefore: number;
  readonly totalAfter: number;
  readonly totalDelta: number;
  readonly categoryBefore: ReadinessCategory;
  readonly categoryAfter: ReadinessCategory;
}

const affectedArea: Readonly<Record<string, { area: ReadinessArea; label: string } | null>> = {
  project: { area: "projectsGithub", label: "Projects & GitHub" },
  hackathon: { area: "hackathons", label: "Hackathons" },
  oss_program: { area: "openSource", label: "Open Source" },
  achievement: null,
  certificate: null,
  oss_evidence: null,
};

function removeOne<T>(values: readonly T[], matches: (value: T) => boolean): readonly T[] {
  const index = values.findIndex(matches);
  return index < 0 ? values : [...values.slice(0, index), ...values.slice(index + 1)];
}

export async function previewWorkImpact(
  raw: WorkReviewInput,
  asOf: string,
  db: Executor = getDb(),
): Promise<WorkImpactPreview> {
  const input = reviewWorkSchema.parse(raw);
  if (input.decision !== "verified") throw new ValidationError("Preview requires verification.");
  const [item] = await db
    .select()
    .from(schema.workItem)
    .where(and(eq(schema.workItem.id, input.id), eq(schema.workItem.version, input.version)));
  if (
    !item ||
    !["pending", "correction_pending"].includes(item.status) ||
    item.archivedAt ||
    item.deletedAt
  )
    throw new NotFoundError("Review item is no longer pending.");
  const active = await getActiveScoringConfig(db);
  const beforeInputs = await loadScoringInputs(item.studentId, asOf, active.config, db);
  let afterInputs: ScoringInputs = beforeInputs;

  if (item.supersedesId) {
    const [previous] = await db
      .select()
      .from(schema.workItem)
      .where(
        and(
          eq(schema.workItem.id, item.supersedesId),
          eq(schema.workItem.studentId, item.studentId),
        ),
      );
    if (!previous || previous.status !== "verified" || previous.archivedAt || previous.deletedAt)
      throw new ValidationError("The original verified item is no longer current.");
    if (item.kind === "project") {
      const [review] = await db
        .select()
        .from(schema.workReview)
        .where(
          and(
            eq(schema.workReview.workItemId, previous.id),
            eq(schema.workReview.itemVersion, previous.version),
            eq(schema.workReview.decision, "verified"),
          ),
        );
      if (review?.mentorRating != null)
        afterInputs = {
          ...afterInputs,
          projects: removeOne(
            afterInputs.projects,
            (value) =>
              value.mentorRating === review.mentorRating &&
              value.liveLinkOk === (review.liveLinkOk === true) &&
              value.realUsersConfirmed === (review.realUsersConfirmed === true),
          ),
        };
    } else if (item.kind === "hackathon") {
      const [old] = await db
        .select()
        .from(schema.hackathonEntry)
        .where(eq(schema.hackathonEntry.workItemId, previous.id));
      if (old)
        afterInputs = {
          ...afterInputs,
          verifiedHackathons: removeOne(
            afterInputs.verifiedHackathons,
            (value) => value.level === old.level && value.result === old.result,
          ),
        };
    } else if (item.kind === "oss_program") {
      const [old] = await db
        .select({ program: schema.ossProgram.program })
        .from(schema.ossProgram)
        .where(eq(schema.ossProgram.workItemId, previous.id));
      if (old)
        afterInputs = {
          ...afterInputs,
          verifiedOssPrograms: removeOne(
            afterInputs.verifiedOssPrograms,
            (value) => value === old.program,
          ),
        };
    }
  }

  if (item.kind === "project") {
    if (input.mentorRating == null || input.liveLinkOk !== true || input.realUsersConfirmed == null)
      throw new ValidationError("Confirm the live link, real-user status and mentor rating.");
    afterInputs = {
      ...afterInputs,
      projects: [
        ...afterInputs.projects,
        {
          mentorRating: input.mentorRating,
          liveLinkOk: input.liveLinkOk,
          realUsersConfirmed: input.realUsersConfirmed,
        },
      ],
    };
  } else if (item.kind === "hackathon") {
    if (!input.level || !input.result)
      throw new ValidationError("Confirm the hackathon level and result.");
    afterInputs = {
      ...afterInputs,
      verifiedHackathons: [
        ...afterInputs.verifiedHackathons,
        { level: input.level, result: input.result },
      ],
    };
  } else if (item.kind === "oss_program") {
    const [program] = await db
      .select({ program: schema.ossProgram.program })
      .from(schema.ossProgram)
      .where(eq(schema.ossProgram.workItemId, item.id));
    if (!program) throw new ValidationError("Program details are missing.");
    afterInputs = {
      ...afterInputs,
      verifiedOssPrograms: [...afterInputs.verifiedOssPrograms, program.program],
    };
  } else if (item.kind === "certificate" && input.certificateChecked !== true) {
    throw new ValidationError("Check the certificate verification URL.");
  }

  const before = computeReadiness(beforeInputs, active.config);
  const after = computeReadiness(afterInputs, active.config);
  const area = affectedArea[item.kind];
  const areaBefore = area ? before.areas[area.area].display : null;
  const areaAfter = area ? after.areas[area.area].display : null;
  return {
    area: area?.area ?? null,
    areaLabel: area?.label ?? null,
    areaBefore,
    areaAfter,
    areaDelta: area ? (after.areas[area.area].tenths - before.areas[area.area].tenths) / 10 : 0,
    totalBefore: before.total,
    totalAfter: after.total,
    totalDelta: (after.totalTenths - before.totalTenths) / 10,
    categoryBefore: before.category,
    categoryAfter: after.category,
  };
}
