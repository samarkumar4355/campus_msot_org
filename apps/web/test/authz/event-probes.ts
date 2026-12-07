import { randomUUID } from "node:crypto";

import { schema } from "@campus-msot/core/authz/testing";
import {
  createEventAction,
  deleteEventAction,
  updateEventAction,
  type EventFields,
} from "@campus-msot/core/events";

import { probeDeps, type Probe, type ProbeContext } from "./hq-probes";

function makeFields(slugSuffix: string): EventFields {
  return {
    slug: `demo-probe-event-${slugSuffix}`,
    title: "DEMO Probe Event",
    descriptionMd: "Synthetic event for authz matrix probe",
    posterUrl: null,
    registrationUrl: "https://events.mirai.test/register",
    startsAt: new Date("2027-01-10T10:00:00.000Z"),
    endsAt: new Date("2027-01-10T11:30:00.000Z"),
    category: "webinar",
    visibility: "members",
    speakerName: "DEMO Speaker",
    speakerConsent: false,
  };
}

function targetCampusId(ctx: ProbeContext) {
  const grant = ctx.viewer.grants.find((item) => item.role === "campus_admin");
  return grant?.campusId ?? ctx.viewer.student?.campusId ?? ctx.fixtures.campuses.G.id;
}

async function existingEvent(ctx: ProbeContext) {
  const campusId = targetCampusId(ctx);
  const actor = ctx.fixtures.fixtures.sa.viewer.userId;
  if (!actor) throw new Error("Missing Super Admin fixture user.");
  const suffix = randomUUID().slice(0, 8);
  const [row] = await ctx.tx
    .insert(schema.event)
    .values({
      campusId,
      slug: `demo-existing-${suffix}`,
      title: `DEMO Existing Event ${suffix}`,
      descriptionMd: "Synthetic existing event",
      registrationUrl: "https://events.mirai.test/register",
      startsAt: new Date("2027-01-10T10:00:00.000Z"),
      endsAt: new Date("2027-01-10T11:30:00.000Z"),
      category: "workshop",
      visibility: "members",
      createdBy: actor,
      updatedBy: actor,
    })
    .returning();
  if (!row) throw new Error("Probe event insert failed.");
  return row;
}

export const EVENT_ACTION_PROBES: Readonly<Record<string, Probe>> = {
  "event.create": (ctx) =>
    createEventAction(
      {
        fields: makeFields(randomUUID().slice(0, 8)),
        ...(ctx.viewer.authenticated &&
        ctx.viewer.grants.some((grant) => grant.role === "super_admin")
          ? { campusId: null }
          : {}),
      },
      probeDeps(ctx),
    ),
  "event.update": async (ctx) => {
    const row = await existingEvent(ctx);
    return updateEventAction(
      {
        id: row.id,
        fields: makeFields(randomUUID().slice(0, 8)),
      },
      probeDeps(ctx),
    );
  },
  "event.delete": async (ctx) =>
    deleteEventAction({ id: (await existingEvent(ctx)).id }, probeDeps(ctx)),
};
