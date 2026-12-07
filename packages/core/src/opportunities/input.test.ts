import { describe, expect, it } from "vitest";

import { opportunityFieldsSchema, type OpportunityFields } from "./input";

export const validOpportunityFields: OpportunityFields = {
  category: "internship",
  subcategory: null,
  title: "DEMO Internship",
  organiser: "DEMO Team",
  organiserType: null,
  editionYear: null,
  descriptionMd: "A synthetic listing",
  applyUrl: "https://example.test/apply",
  sourceUrl: null,
  mode: "remote",
  locations: [],
  isPaid: true,
  compMin: 15000,
  compMax: 25000,
  currency: "INR",
  compPeriod: "month",
  opensAt: new Date("2026-12-01T00:00:00Z"),
  deadlineAt: new Date("2026-12-31T00:00:00Z"),
  deadlineTz: "Asia/Kolkata",
  startsOn: null,
  endsOn: null,
  eligYears: [2, 3],
  eligDegrees: ["B.Tech"],
  eligBranches: ["CSE"],
  eligMinAge: 18,
  eligMaxAge: 25,
  eligGender: "any",
  eligGenderNote: null,
  eligRegions: [],
  experienceLevel: null,
  skills: ["TypeScript"],
  requiredDocuments: [],
  eligibilityNotes: null,
  contact: null,
  bannerUrl: null,
};
describe("manual opportunity validation", () => {
  it.each([
    [{ applyUrl: "http://example.test/apply" }, "applyUrl"],
    [
      { opensAt: new Date("2026-12-31T00:00:00Z"), deadlineAt: new Date("2026-12-01T00:00:00Z") },
      "deadlineAt",
    ],
    [{ compMin: 30000, compMax: 10000 }, "compMax"],
    [{ currency: null }, "currency"],
    [{ eligMinAge: 13 }, "eligMinAge"],
    [{ eligMaxAge: 101 }, "eligMaxAge"],
    [{ eligMinAge: 26, eligMaxAge: 25 }, "eligMaxAge"],
    [{ mode: null }, "mode"],
    [{ isPaid: null }, "isPaid"],
    [{ eligGender: "other", eligGenderNote: null }, "eligGenderNote"],
    [{ deadlineTz: "" }, "deadlineTz"],
    [{ deadlineTz: "Invalid/Timezone" }, "deadlineTz"],
  ] as const)("rejects %j at %s", (override, path) => {
    const result = opportunityFieldsSchema.safeParse({ ...validOpportunityFields, ...override });
    expect(result.success).toBe(false);
    if (!result.success)
      expect(result.error.issues.some((issue) => issue.path.join(".") === path)).toBe(true);
  });
  it("accepts the manual listing with explicit compensation and eligibility", () => {
    expect(opportunityFieldsSchema.safeParse(validOpportunityFields).success).toBe(true);
  });
});
