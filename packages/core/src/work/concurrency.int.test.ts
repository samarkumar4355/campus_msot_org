import { randomUUID } from "node:crypto";

import { eq, inArray } from "drizzle-orm";
import { expect, it } from "vitest";

import { schema } from "@campus-msot/db";
import { makeCampus, makeStudent, makeUser } from "@campus-msot/db/test-fixtures";
import { testDb } from "@campus-msot/db/test-harness";

import { type AuthenticatedViewer } from "../authz";
import {
  createWorkDraftAction,
  requestWorkCorrectionAction,
  reviewWorkAction,
  submitWorkAction,
  type WorkContent,
} from "./index";

it("serializes concurrent cap checks, duplicate decisions and competing corrections", async () => {
  const db = testDb();
  const tag = randomUUID().slice(0, 8);
  const campus = await makeCampus(db, { slug: `work-race-${tag}` });
  const user = await makeUser(db, { email: `work-race-${tag}@example.test` });
  const staff = await makeUser(db, { email: `work-review-${tag}@example.test` });
  const student = await makeStudent(db, campus.id, { userId: user.id, status: "active" });
  const viewer: AuthenticatedViewer = {
    authenticated: true,
    userId: user.id,
    email: user.email,
    name: user.name,
    emailVerified: true,
    twoFactorEnabled: false,
    grants: [],
    session: { id: randomUUID(), createdAt: new Date(), lastActiveAt: new Date(), reauthAt: null },
    student: {
      id: student.id,
      campusId: campus.id,
      rollNo: student.rollNo,
      status: "active",
      batchId: null,
      sectionId: null,
      profileComplete: true,
    },
  };
  const reviewer: AuthenticatedViewer = {
    ...viewer,
    userId: staff.id,
    email: staff.email,
    student: undefined,
    grants: [
      { id: randomUUID(), role: "campus_admin", campusId: campus.id, title: "campus_manager" },
    ],
  };
  const own = { db, getViewer: () => Promise.resolve(viewer) };
  const admin = { db, getViewer: () => Promise.resolve(reviewer) };
  const content: WorkContent = {
    kind: "project",
    title: "DEMO concurrency",
    details: {
      shortDesc: "DEMO",
      longDesc: "DEMO",
      category: "personal",
      role: "Author",
      techTags: [],
      liveUrl: "https://example.test",
      hasRealUsers: false,
      team: [],
    },
  };
  try {
    for (let i = 0; i < 19; i++) await createWorkDraftAction(content, own);
    const creates = await Promise.allSettled([
      createWorkDraftAction(content, own),
      createWorkDraftAction(content, own),
    ]);
    expect(creates.filter((entry) => entry.status === "fulfilled")).toHaveLength(1);
    const saved = creates.find((entry) => entry.status === "fulfilled");
    if (!saved || saved.status !== "fulfilled") throw new Error("Expected one created item.");
    const item = { id: saved.value.id, version: saved.value.version };
    await submitWorkAction(item, own);
    const review = {
      ...item,
      decision: "verified",
      mentorRating: 4,
      liveLinkOk: true,
      realUsersConfirmed: false,
    };
    const reviews = await Promise.allSettled([
      reviewWorkAction(review, admin),
      reviewWorkAction(review, admin),
    ]);
    expect(reviews.filter((entry) => entry.status === "fulfilled")).toHaveLength(1);
    expect(
      await db.select().from(schema.workReview).where(eq(schema.workReview.workItemId, item.id)),
    ).toHaveLength(1);
    const corrections = await Promise.allSettled([
      requestWorkCorrectionAction(item, own),
      requestWorkCorrectionAction(item, own),
    ]);
    expect(corrections.filter((entry) => entry.status === "fulfilled")).toHaveLength(1);
    const items = await db
      .select()
      .from(schema.workItem)
      .where(eq(schema.workItem.studentId, student.id));
    expect(items).toHaveLength(21);
    expect(items.filter((row) => row.supersedesId === item.id)).toHaveLength(1);
    for (const attempt of [...creates, ...reviews, ...corrections]) {
      if (attempt.status === "rejected")
        expect(attempt.reason).toMatchObject({ code: "VALIDATION_ERROR" });
    }
  } finally {
    const items = db
      .select({ id: schema.workItem.id })
      .from(schema.workItem)
      .where(eq(schema.workItem.studentId, student.id));
    await db.delete(schema.workReview).where(inArray(schema.workReview.workItemId, items));
    await db.delete(schema.project).where(inArray(schema.project.workItemId, items));
    await db.delete(schema.workItem).where(eq(schema.workItem.studentId, student.id));
    await db.delete(schema.student).where(eq(schema.student.id, student.id));
    await db.delete(schema.user).where(inArray(schema.user.id, [user.id, staff.id]));
    await db.delete(schema.campus).where(eq(schema.campus.id, campus.id));
  }
});
