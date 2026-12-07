import { randomUUID } from "node:crypto";

import { schema } from "@campus-msot/core/authz/testing";
import {
  createOpportunityAction,
  deleteOpportunityAction,
  setOpportunityStatusAction,
  setOpportunityBookmarkAction,
  updateOpportunityAction,
  type OpportunityFields,
} from "@campus-msot/core/opportunities";

import { probeDeps, type Probe, type ProbeContext } from "./hq-probes";

const fields: OpportunityFields = {
  category: "hackathon",
  subcategory: null,
  title: "DEMO Probe Opportunity",
  organiser: "DEMO Organiser",
  descriptionMd: "Synthetic opportunity",
  applyUrl: "https://example.test/apply",
  sourceUrl: null,
  mode: null,
  locations: [],
  isPaid: null,
  compMin: null,
  compMax: null,
  currency: null,
  compPeriod: null,
  opensAt: null,
  deadlineAt: null,
  deadlineTz: "Asia/Kolkata",
  startsOn: null,
  endsOn: null,
  eligYears: [],
  eligDegrees: [],
  eligBranches: [],
  eligMinAge: null,
  eligMaxAge: null,
  eligGender: "any",
  eligGenderNote: null,
  eligRegions: [],
  experienceLevel: null,
  skills: [],
  requiredDocuments: [],
  eligibilityNotes: null,
  contact: null,
  bannerUrl: null,
};

function target(ctx: ProbeContext) {
  const grant = ctx.viewer.grants.find((item) => item.role === "campus_admin");
  return grant?.campusId ?? ctx.viewer.student?.campusId ?? ctx.fixtures.campuses.G.id;
}
async function existing(ctx: ProbeContext) {
  const campusId = target(ctx);
  const actor = ctx.fixtures.fixtures.sa.viewer.userId;
  if (!actor) throw new Error("Missing Super Admin fixture user.");
  const [row] = await ctx.tx
    .insert(schema.opportunity)
    .values({
      category: "hackathon",
      title: `DEMO Probe ${randomUUID()}`,
      organiser: "DEMO Organiser",
      descriptionMd: "Synthetic opportunity",
      applyUrl: "https://example.test/apply",
      deadlineTz: "Asia/Kolkata",
      ownerScope: "campus",
      ownerCampusId: campusId,
      publishStatus: "published",
      createdBy: actor,
      updatedBy: actor,
    })
    .returning();
  if (!row) throw new Error("Probe opportunity insert failed.");
  await ctx.tx.insert(schema.opportunityTargetCampus).values({ opportunityId: row.id, campusId });
  return row;
}
export const OPPORTUNITY_ACTION_PROBES: Readonly<Record<string, Probe>> = {
  "opportunity.bookmark": async (ctx) =>
    setOpportunityBookmarkAction({ id: (await existing(ctx)).id, saved: true }, probeDeps(ctx)),
  "opportunity.create": (ctx) =>
    createOpportunityAction(
      {
        fields,
        targetCampusIds:
          ctx.viewer.authenticated &&
          ctx.viewer.grants.some((grant) => grant.role === "super_admin")
            ? [ctx.fixtures.campuses.G.id]
            : [],
        targetsAll: false,
      },
      probeDeps(ctx),
    ),
  "opportunity.update": async (ctx) => {
    const row = await existing(ctx);
    return updateOpportunityAction(
      {
        id: row.id,
        fields,
        targetCampusIds:
          ctx.viewer.authenticated &&
          ctx.viewer.grants.some((grant) => grant.role === "super_admin")
            ? [target(ctx)]
            : [],
        targetsAll: false,
      },
      probeDeps(ctx),
    );
  },
  "opportunity.status": async (ctx) =>
    setOpportunityStatusAction(
      { id: (await existing(ctx)).id, status: "published" },
      probeDeps(ctx),
    ),
  "opportunity.delete": async (ctx) =>
    deleteOpportunityAction({ id: (await existing(ctx)).id }, probeDeps(ctx)),
};
