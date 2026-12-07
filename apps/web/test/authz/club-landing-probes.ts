import { randomUUID } from "node:crypto";

import { schema } from "@campus-msot/core/authz/testing";
import {
  createClubAction,
  deleteClubAction,
  joinClubAction,
  leaveClubAction,
  updateClubAction,
  type ClubFields,
} from "@campus-msot/core/clubs";
import {
  createLandingCardAction,
  deleteLandingCardAction,
  updateLandingCardAction,
  type LandingCardFields,
} from "@campus-msot/core/landing";

import { probeDeps, type Probe, type ProbeContext } from "./hq-probes";

function makeClubFields(suffix: string): ClubFields {
  return {
    slug: `demo-probe-club-${suffix}`,
    name: `DEMO Probe Club ${suffix}`,
    category: "technical",
    description: "Synthetic club for authz matrix probe",
    logoUrl: null,
    leadStudentId: null,
    mentors: [],
  };
}

function targetCampusId(ctx: ProbeContext) {
  const grant = ctx.viewer.grants.find((item) => item.role === "campus_admin");
  return grant?.campusId ?? ctx.viewer.student?.campusId ?? ctx.fixtures.campuses.G.id;
}

async function existingClub(ctx: ProbeContext) {
  const campusId = targetCampusId(ctx);
  const actor = ctx.fixtures.fixtures.sa.viewer.userId;
  if (!actor) throw new Error("Missing Super Admin fixture user.");
  const suffix = randomUUID().slice(0, 8);
  const [row] = await ctx.tx
    .insert(schema.club)
    .values({
      campusId,
      slug: `demo-club-${suffix}`,
      name: `DEMO Club ${suffix}`,
      category: "technical",
      description: "Synthetic club",
      createdBy: actor,
      updatedBy: actor,
    })
    .returning();
  if (!row) throw new Error("Probe club insert failed.");
  return row;
}

const cardFields: LandingCardFields = {
  title: "DEMO Probe Card",
  description: "Synthetic landing card",
  link: "/events",
  imageUrl: "https://cdn.mirai.test/card.png",
  order: 0,
  active: true,
};

async function existingLandingCard(ctx: ProbeContext) {
  const actor = ctx.fixtures.fixtures.sa.viewer.userId;
  if (!actor) throw new Error("Missing Super Admin fixture user.");
  const [row] = await ctx.tx
    .insert(schema.landingCard)
    .values({
      ...cardFields,
      createdBy: actor,
      updatedBy: actor,
    })
    .returning();
  if (!row) throw new Error("Probe landing card insert failed.");
  return row;
}

export const CLUB_AND_LANDING_ACTION_PROBES: Readonly<Record<string, Probe>> = {
  "club.create": (ctx) =>
    createClubAction(
      {
        fields: makeClubFields(randomUUID().slice(0, 8)),
        ...(ctx.viewer.authenticated &&
        ctx.viewer.grants.some((grant) => grant.role === "super_admin")
          ? { campusId: ctx.fixtures.campuses.G.id }
          : {}),
      },
      probeDeps(ctx),
    ),
  "club.update": async (ctx) => {
    const row = await existingClub(ctx);
    return updateClubAction(
      {
        id: row.id,
        fields: makeClubFields(randomUUID().slice(0, 8)),
      },
      probeDeps(ctx),
    );
  },
  "club.delete": async (ctx) =>
    deleteClubAction({ id: (await existingClub(ctx)).id }, probeDeps(ctx)),
  "club.join": async (ctx) => {
    const row = await existingClub(ctx);
    return joinClubAction({ clubId: row.id }, probeDeps(ctx));
  },
  "club.leave": async (ctx) => {
    const row = await existingClub(ctx);
    return leaveClubAction({ clubId: row.id }, probeDeps(ctx));
  },
  "landing_card.create": (ctx) => createLandingCardAction({ fields: cardFields }, probeDeps(ctx)),
  "landing_card.update": async (ctx) =>
    updateLandingCardAction(
      { id: (await existingLandingCard(ctx)).id, fields: cardFields },
      probeDeps(ctx),
    ),
  "landing_card.delete": async (ctx) =>
    deleteLandingCardAction({ id: (await existingLandingCard(ctx)).id }, probeDeps(ctx)),
};
