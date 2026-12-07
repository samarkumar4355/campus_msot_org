import { getTableColumns } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { schema } from "@campus-msot/db";

import { FIELD_REGISTRY, project, ValidationError } from "../authz";
import { workContentSchema } from "./input";
import { transitionWork, type WorkEvent, type WorkStatus } from "./state";

const events: readonly WorkEvent[] = ["edit", "submit", "withdraw", "delete"];
// No approval step: submit publishes ("verified"); a published item stays editable and deletable.
// "pending", "rejected" and "correction_pending" exist only on rows from before the change.
const cases: readonly [WorkStatus, readonly (WorkStatus | "deleted" | null)[]][] = [
  ["draft", ["draft", "verified", null, "deleted"]],
  ["pending", ["verified", null, "draft", "deleted"]],
  ["verified", ["verified", null, "draft", "deleted"]],
  ["rejected", ["verified", null, null, "deleted"]],
  ["correction_pending", [null, null, null, "deleted"]],
];
describe("work transition contract", () => {
  for (const [status, expected] of cases)
    for (const [i, event] of events.entries()) {
      it(`${status} + ${event}: ${expected[i] ?? "forbidden"}`, () => {
        const run = () => transitionWork({ status, deletedAt: null, archivedAt: null }, event);
        if (expected[i]) expect(run()).toBe(expected[i]);
        else expect(run).toThrow(ValidationError);
      });
    }
  for (const [status] of cases)
    for (const event of events) {
      it(`closed ${status} rejects ${event}`, () => {
        expect(() =>
          transitionWork({ status, deletedAt: new Date(), archivedAt: null }, event),
        ).toThrow(ValidationError);
        expect(() =>
          transitionWork({ status, deletedAt: null, archivedAt: new Date() }, event),
        ).toThrow(ValidationError);
      });
    }
});
it("registers every work and review column and keeps pending fields and private notes out of member projections", () => {
  const tables = {
    work_item: schema.workItem,
    project: schema.project,
    achievement: schema.achievement,
    certificate: schema.certificate,
    hackathon_entry: schema.hackathonEntry,
    oss_evidence: schema.ossEvidence,
    oss_program: schema.ossProgram,
    work_review: schema.workReview,
  } as const;
  for (const [entity, table] of Object.entries(tables) as [
    keyof typeof tables,
    (typeof tables)[keyof typeof tables],
  ][]) {
    expect(FIELD_REGISTRY[entity].map((field) => field.key).sort()).toEqual(
      Object.keys(getTableColumns(table)).sort(),
    );
  }
  expect(
    project({ title: "Private", status: "pending" }, "work_item", "members", {
      workStatus: "pending",
    }),
  ).toEqual({});
  expect(
    project({ title: "Verified" }, "work_item", "members", { workStatus: "verified" }),
  ).toEqual({ title: "Verified" });
  expect(project({ title: "Fail closed" }, "work_item", "members")).toEqual({});
  const review = {
    mentorRating: 4,
    studentReason: "Fix link",
    privateNote: "Staff only",
    reviewerUserId: "private",
  };
  expect(project(review, "work_review", "self")).toEqual({
    mentorRating: 4,
    studentReason: "Fix link",
  });
  expect(
    project(review, "work_review", "members", {
      workStatus: "verified",
      audiences: { privateNote: "members" },
    }),
  ).toEqual({});
  expect(project(review, "work_review", "campus_admin_student")).toEqual(review);
  expect(project(review, "work_review", "super_admin")).toEqual(review);
});
it("validates project limits, optional repo, dates, safe links and rejects server-only fields", () => {
  const content = {
    kind: "project",
    title: "DEMO",
    details: {
      shortDesc: "Demo",
      longDesc: "Demo",
      category: "personal",
      role: "Author",
      techTags: [],
      liveUrl: "https://example.test/app?utm_source=test",
      hasRealUsers: false,
      team: [],
    },
  };
  expect(workContentSchema.parse(content).details).toHaveProperty(
    "liveUrl",
    "https://example.test/app",
  );
  for (const change of [
    { liveUrl: undefined },
    { liveUrl: "javascript:alert(1)" },
    { liveUrl: "https://user:pass@example.test" },
    { shortDesc: "x".repeat(161) },
    { longDesc: "x".repeat(4001) },
    { techTags: Array.from({ length: 16 }, () => "tag") },
    { startedOn: "2026-03-02", completedOn: "2026-03-01" },
    { startedOn: "2026-02-30" },
  ]) {
    expect(
      workContentSchema.safeParse({ ...content, details: { ...content.details, ...change } })
        .success,
    ).toBe(false);
  }
  expect(workContentSchema.safeParse({ ...content, campusId: "injected" }).success).toBe(false);
  expect(
    workContentSchema.safeParse({ ...content, details: { ...content.details, mentorRating: 5 } })
      .success,
  ).toBe(false);
});
