import { eq } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";

import { schema } from "@campus-msot/db";
import { withRollback } from "@campus-msot/db/test-harness";

import { NotFoundError, UnauthenticatedError, scopeFor } from "../authz";
import { seedAuthzFixtures } from "../authz/testing";
import { setSetting } from "../settings";
import {
  getStudentOpportunity,
  listSavedOpportunities,
  listStudentOpportunities,
  profileMatchPredicate,
  setOpportunityBookmarkAction,
} from "./student";

const now = new Date("2030-01-01T00:00:00.000Z");
function at(days: number): Date {
  return new Date(now.getTime() + days * 86400000);
}

describe("student opportunities", () => {
  it("AC-OPP-01: every filter narrows fixture listings, with FTS and trigram search", () =>
    withRollback(async (db) => {
      const f = await seedAuthzFixtures(db);
      const actor = f.fixtures.sa.userId!;
      const [alpha] = await db
        .insert(schema.opportunity)
        .values({
          category: "hackathon",
          title: "DEMO Quantum Challenge",
          organiser: "Acme Labs",
          descriptionMd: "Synthetic",
          applyUrl: "https://example.test/alpha",
          deadlineTz: "Asia/Kolkata",
          ownerScope: "global",
          targetsAll: true,
          publishStatus: "published",
          createdBy: actor,
          updatedBy: actor,
          opensAt: at(-1),
          deadlineAt: at(3),
          eligYears: [2],
          eligDegrees: ["BTECH"],
          eligBranches: ["CSE"],
          eligMinAge: 18,
          eligMaxAge: 25,
          eligGender: "women_only",
          isPaid: true,
          compMin: "15000",
          compMax: "25000",
          currency: "INR",
          compPeriod: "month",
          locations: ["Delhi"],
          mode: "remote",
          skills: ["Python"],
          experienceLevel: "beginner",
        })
        .returning();
      const [beta] = await db
        .insert(schema.opportunity)
        .values({
          category: "job",
          title: "DEMO Finance Analyst",
          organiser: "Zenith Group",
          descriptionMd: "Synthetic",
          applyUrl: "https://example.test/beta",
          deadlineTz: "Asia/Kolkata",
          ownerScope: "global",
          targetsAll: true,
          publishStatus: "published",
          createdBy: actor,
          updatedBy: actor,
          opensAt: at(5),
          deadlineAt: at(30),
          eligYears: [4],
          eligDegrees: ["MBA"],
          eligBranches: ["Finance"],
          eligMinAge: 30,
          eligMaxAge: 45,
          eligGender: "any",
          isPaid: false,
          locations: ["Jaipur"],
          mode: "onsite",
          skills: ["Excel"],
          experienceLevel: "expert",
        })
        .returning();
      const [otherCampus] = await db
        .insert(schema.opportunity)
        .values({
          category: "other",
          title: "DEMO Jaipur Only",
          organiser: "Jaipur Team",
          descriptionMd: "Synthetic",
          applyUrl: "https://example.test/jaipur",
          deadlineTz: "Asia/Kolkata",
          ownerScope: "global",
          publishStatus: "published",
          createdBy: actor,
          updatedBy: actor,
          deadlineAt: at(2),
        })
        .returning();
      await db
        .insert(schema.opportunityTargetCampus)
        .values({ opportunityId: otherCampus!.id, campusId: f.campuses.J.id });
      const [draft] = await db
        .insert(schema.opportunity)
        .values({
          category: "other",
          title: "DEMO Draft",
          organiser: "HQ",
          descriptionMd: "Synthetic",
          applyUrl: "https://example.test/draft",
          deadlineTz: "Asia/Kolkata",
          ownerScope: "global",
          targetsAll: true,
          publishStatus: "draft",
          createdBy: actor,
          updatedBy: actor,
        })
        .returning();
      const [expired] = await db
        .insert(schema.opportunity)
        .values({
          category: "other",
          title: "DEMO Expired",
          organiser: "HQ",
          descriptionMd: "Synthetic",
          applyUrl: "https://example.test/expired",
          deadlineTz: "Asia/Kolkata",
          ownerScope: "global",
          targetsAll: true,
          publishStatus: "published",
          createdBy: actor,
          updatedBy: actor,
          deadlineAt: at(-2),
        })
        .returning();
      const viewer = f.fixtures.stuG1.viewer;
      const scope = await scopeFor(viewer, "opportunities", "read", { db });
      const ids = async (filters: Record<string, unknown>) =>
        (await listStudentOpportunities(viewer, scope, filters, db, now)).rows.map(
          ({ opportunity }) => opportunity.id,
        );
      expect(await ids({})).toEqual([alpha!.id, beta!.id]);
      for (const filters of [
        { category: "hackathon" },
        { year: 2 },
        { deadlineTo: "2030-01-05" },
        { closingSoon: "true" },
        { age: 23 },
        { gender: "women_only" },
        { paid: "paid" },
        { compMin: 20000 },
        { compMax: 20000 },
        { location: "delhi" },
        { mode: "remote" },
        { skills: "python" },
        { degree: "BTECH" },
        { branch: "CSE" },
        { experience: "beginner" },
        { organiser: "Acme" },
        { keyword: "Quantum" },
      ])
        expect(await ids(filters), JSON.stringify(filters)).toEqual([alpha!.id]);
      expect(await ids({ deadlineFrom: "2030-01-10" })).toEqual([beta!.id]);
      expect(await ids({ paid: "unpaid" })).toEqual([beta!.id]);
      expect(await ids({ keyword: "Quantm" })).toEqual([alpha!.id]);
      expect(await ids({ page: 2 })).toEqual([]);
      await setSetting(db, "opportunities.closingSoonDays", 2);
      expect(await ids({ closingSoon: "true" })).toEqual([]);
      await expect(
        getStudentOpportunity(viewer, scope, otherCampus!.id, db, now),
      ).rejects.toBeInstanceOf(NotFoundError);
      await expect(getStudentOpportunity(viewer, scope, draft!.id, db, now)).rejects.toBeInstanceOf(
        NotFoundError,
      );
      await expect(
        getStudentOpportunity(viewer, scope, expired!.id, db, now),
      ).rejects.toBeInstanceOf(NotFoundError);
      const jViewer = f.fixtures.stuJ1.viewer;
      const jScope = await scopeFor(jViewer, "opportunities", "read", { db });
      expect(
        (await getStudentOpportunity(jViewer, jScope, otherCampus!.id, db, now)).opportunity.id,
      ).toBe(otherCampus!.id);
    }));

  it("AC-OPP-05/06: anonymous denial, roster-only matching, and own bookmark", () =>
    withRollback(async (db) => {
      const f = await seedAuthzFixtures(db);
      const actor = f.fixtures.sa.userId!;
      const [program] = await db
        .insert(schema.program)
        .values({ code: "BTECH-CSE", name: "B.Tech CSE", durationYears: 4 })
        .returning();
      const studentId = f.fixtures.stuG1.viewer.student!.id;
      const [enrolment] = await db
        .select()
        .from(schema.enrolment)
        .where(eq(schema.enrolment.studentId, studentId));
      await db
        .update(schema.batch)
        .set({ programId: program!.id })
        .where(eq(schema.batch.id, enrolment!.batchId));
      const [session] = await db
        .insert(schema.academicSession)
        .values({ label: "2030-31", startsOn: "2030-01-01", endsOn: "2031-01-01", isCurrent: true })
        .returning();
      await db
        .insert(schema.batchSessionYear)
        .values({ batchId: enrolment!.batchId, sessionId: session!.id, yearOfStudy: 2 });
      const [match] = await db
        .insert(schema.opportunity)
        .values({
          category: "fellowship",
          title: "DEMO Match",
          organiser: "HQ",
          descriptionMd: "Synthetic",
          applyUrl: "https://example.test/match",
          deadlineTz: "Asia/Kolkata",
          ownerScope: "global",
          targetsAll: true,
          publishStatus: "published",
          createdBy: actor,
          updatedBy: actor,
          eligYears: [2],
          eligDegrees: ["BTECH"],
          eligBranches: ["CSE"],
          eligGender: "women_only",
          eligMinAge: 30,
        })
        .returning();
      const [noMatch] = await db
        .insert(schema.opportunity)
        .values({
          category: "fellowship",
          title: "DEMO Nonmatch",
          organiser: "HQ",
          descriptionMd: "Synthetic",
          applyUrl: "https://example.test/nonmatch",
          deadlineTz: "Asia/Kolkata",
          ownerScope: "global",
          targetsAll: true,
          publishStatus: "published",
          createdBy: actor,
          updatedBy: actor,
          eligYears: [4],
          eligDegrees: ["MBA"],
        })
        .returning();
      const viewer = f.fixtures.stuG1.viewer;
      const scope = await scopeFor(viewer, "opportunities", "read", { db });
      const matches = await listStudentOpportunities(
        viewer,
        scope,
        { matchesProfile: "true" },
        db,
        now,
      );
      expect(matches.rows.map(({ opportunity }) => opportunity.id)).toEqual([match!.id]);
      expect(matches.rows.some(({ opportunity }) => opportunity.id === noMatch!.id)).toBe(false);
      const unknownViewer = f.fixtures.stuG3.viewer;
      const unknownScope = await scopeFor(unknownViewer, "opportunities", "read", { db });
      expect(
        (
          await listStudentOpportunities(
            unknownViewer,
            unknownScope,
            { matchesProfile: "true" },
            db,
            now,
          )
        ).rows,
      ).toEqual([]);
      const query = new PgDialect().sqlToQuery(
        profileMatchPredicate({ year: 2, degree: "BTECH", branch: "CSE" }),
      ).sql;
      expect(query).not.toMatch(/elig_gender|elig_min_age|elig_max_age/i);
      await expect(
        scopeFor(f.fixtures.anon.viewer, "opportunities", "read", { db }),
      ).rejects.toBeInstanceOf(UnauthenticatedError);
      await setOpportunityBookmarkAction(
        { id: match!.id, saved: true },
        { db, getViewer: () => Promise.resolve(viewer) },
      );
      expect(
        (await listSavedOpportunities(viewer, scope, db, now)).map(
          ({ opportunity }) => opportunity.id,
        ),
      ).toEqual([match!.id]);
      await setOpportunityBookmarkAction(
        { id: match!.id, saved: false },
        { db, getViewer: () => Promise.resolve(viewer) },
      );
      expect(await listSavedOpportunities(viewer, scope, db, now)).toEqual([]);
    }));
});
