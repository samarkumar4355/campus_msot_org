import { randomUUID } from "node:crypto";

import { schema } from "@campus-msot/core/authz/testing";
import {
  createBlogAction,
  createMeetingAction,
  deleteBlogAction,
  deleteMeetingAction,
  handOverPresidencyAction,
  removeCampusAccessAction,
  updateBlogAction,
  updateMeetingAction,
} from "@campus-msot/core/community";

import { probeDeps, type Probe, type ProbeContext } from "./hq-probes";

// Campus-manager actions (blogs, presidents' meeting, president handover). Each probe seeds its
// own rows on the viewer's campus (G unless the viewer is the campus J admin), so a campus
// manager is allowed and everyone else (students, HQ) is denied by the policy.

function viewerCampusId(ctx: ProbeContext): string {
  return ctx.viewer.userId === ctx.fixtures.fixtures.caJ.userId
    ? ctx.fixtures.campuses.J.id
    : ctx.fixtures.campuses.G.id;
}

const blogFields = () => {
  const slug = `probe-${randomUUID().slice(0, 8)}`;
  return { title: "PROBE post", slug, summary: null, bodyMd: "PROBE body." };
};

async function seedBlog(ctx: ProbeContext) {
  const [row] = await ctx.tx
    .insert(schema.campusBlogPost)
    .values({
      ...blogFields(),
      campusId: viewerCampusId(ctx),
      authorUserId: ctx.fixtures.fixtures.caG.userId!,
    })
    .returning();
  if (!row) throw new Error("Missing probe blog post");
  return row;
}

const meetingFields = {
  heldOn: "2026-12-04",
  title: "PROBE meeting",
  agenda: "PROBE agenda",
  notes: null,
  meetingUrl: null,
};

async function seedMeeting(ctx: ProbeContext) {
  const author = ctx.fixtures.fixtures.caG.userId!;
  const [row] = await ctx.tx
    .insert(schema.presidentsMeeting)
    .values({
      ...meetingFields,
      campusId: viewerCampusId(ctx),
      createdBy: author,
      updatedBy: author,
    })
    .returning();
  if (!row) throw new Error("Missing probe meeting");
  return row;
}

async function seedStudentAccount(ctx: ProbeContext) {
  const tag = randomUUID().slice(0, 8);
  const [person] = await ctx.tx
    .insert(schema.user)
    .values({
      name: `PROBE Next President ${tag}`,
      email: `probe.next.${tag}@students.example.test`,
      emailVerified: true,
      status: "active",
    })
    .returning();
  if (!person) throw new Error("Missing probe user");
  const [student] = await ctx.tx
    .insert(schema.student)
    .values({
      campusId: viewerCampusId(ctx),
      rollNo: `HANDOVER-${tag}`,
      fullName: person.name,
      officialEmail: person.email,
      status: "active",
      userId: person.id,
    })
    .returning();
  if (!student) throw new Error("Missing probe student");
  return { person, student };
}

export const COMMUNITY_ACTION_PROBES: Readonly<Record<string, Probe>> = {
  "blog.create": (ctx) => createBlogAction({ fields: blogFields() }, probeDeps(ctx)),
  "blog.update": async (ctx) => {
    const post = await seedBlog(ctx);
    return updateBlogAction({ id: post.id, fields: blogFields() }, probeDeps(ctx));
  },
  "blog.delete": async (ctx) => {
    const post = await seedBlog(ctx);
    return deleteBlogAction({ id: post.id }, probeDeps(ctx));
  },
  "meeting.create": (ctx) => createMeetingAction({ fields: meetingFields }, probeDeps(ctx)),
  "meeting.update": async (ctx) => {
    const meeting = await seedMeeting(ctx);
    return updateMeetingAction({ id: meeting.id, fields: meetingFields }, probeDeps(ctx));
  },
  "meeting.delete": async (ctx) => {
    const meeting = await seedMeeting(ctx);
    return deleteMeetingAction({ id: meeting.id }, probeDeps(ctx));
  },
  "team.handover": async (ctx) => {
    const { student } = await seedStudentAccount(ctx);
    return handOverPresidencyAction({ studentId: student.id, note: null }, probeDeps(ctx));
  },
  "team.revoke": async (ctx) => {
    const { person } = await seedStudentAccount(ctx);
    const [grant] = await ctx.tx
      .insert(schema.roleAssignment)
      .values({
        userId: person.id,
        role: "campus_admin",
        campusId: viewerCampusId(ctx),
        title: "vice_president",
      })
      .returning();
    if (!grant) throw new Error("Missing probe grant");
    return removeCampusAccessAction({ grantId: grant.id, reason: "matrix probe" }, probeDeps(ctx));
  },
};
