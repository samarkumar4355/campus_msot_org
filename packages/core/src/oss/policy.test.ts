import { describe, expect, it } from "vitest";

import {
  classifyPr,
  countPrs,
  DEFAULT_OSS_POLICY,
  type ClassifierInput,
  type ClassificationContext,
} from "./policy";

const pr: ClassifierInput = {
  githubId: "1",
  authorGithubId: "10",
  authorLogin: "demo-student",
  authorIsBot: false,
  ownerLogin: "demo-org",
  ownerGithubId: "20",
  repositoryId: "30",
  ownerType: "Organization",
  isPrivate: false,
  labels: [],
  createdAt: new Date("2026-08-01"),
  state: "closed",
  mergedAt: new Date("2026-08-02"),
  adminReason: null,
};
const ctx: ClassificationContext = {
  verifiedGithubId: "10",
  login: "demo-student",
  enrolledAt: new Date("2026-07-01"),
  otherStudentGithubIds: new Set(["40"]),
};
describe("plan §11.5 qualifying PR rules", () => {
  it("1 requires verified numeric author ID", () => {
    expect(classifyPr(pr, ctx, DEFAULT_OSS_POLICY).qualifying).toBe(true);
    expect(classifyPr(pr, { ...ctx, verifiedGithubId: null }, DEFAULT_OSS_POLICY).qualifying).toBe(
      false,
    );
    expect(classifyPr({ ...pr, authorGithubId: "11" }, ctx, DEFAULT_OSS_POLICY).qualifying).toBe(
      false,
    );
  });
  it("2 excludes private repositories", () =>
    expect(classifyPr({ ...pr, isPrivate: true }, ctx, DEFAULT_OSS_POLICY).qualifying).toBe(false));
  it("3 excludes self-owned repositories by login or immutable identity", () => {
    for (const self of [{ ownerLogin: "DEMO-STUDENT" }, { ownerGithubId: "10" }])
      expect(classifyPr({ ...pr, ...self }, ctx, DEFAULT_OSS_POLICY)).toMatchObject({
        qualifying: false,
        external: false,
        disqualifyReason: "self_owned",
      });
  });
  it("4 applies denylist ignoring case and keeps other-student toggle off by default", () => {
    expect(
      classifyPr(pr, ctx, { ...DEFAULT_OSS_POLICY, internalOwnerDenylist: ["DEMO-ORG"] }),
    ).toMatchObject({ external: false, disqualifyReason: "excluded_owner" });
    expect(classifyPr({ ...pr, ownerGithubId: "40" }, ctx, DEFAULT_OSS_POLICY).qualifying).toBe(
      true,
    );
    expect(
      classifyPr({ ...pr, ownerGithubId: "40" }, ctx, {
        ...DEFAULT_OSS_POLICY,
        excludeOtherStudents: true,
      }).disqualifyReason,
    ).toBe("excluded_owner");
  });
  it("5 excludes bot logins and provider Bot actors", () => {
    expect(
      classifyPr({ ...pr, authorLogin: "demo[bot]" }, ctx, DEFAULT_OSS_POLICY).disqualifyReason,
    ).toBe("bot");
    expect(classifyPr({ ...pr, authorIsBot: true }, ctx, DEFAULT_OSS_POLICY).disqualifyReason).toBe(
      "bot",
    );
  });
  it.each(["SPAM", "Invalid"])("6 excludes label %s", (label) =>
    expect(classifyPr({ ...pr, labels: [label] }, ctx, DEFAULT_OSS_POLICY).disqualifyReason).toBe(
      "spam_label",
    ),
  );
  it("7 enrolment window is opt-in with inclusive start", () => {
    const before = { ...pr, createdAt: new Date("2026-01-01") };
    expect(classifyPr(before, ctx, DEFAULT_OSS_POLICY).qualifying).toBe(true);
    expect(
      classifyPr(before, ctx, { ...DEFAULT_OSS_POLICY, enrolmentWindow: true }).disqualifyReason,
    ).toBe("before_window");
    expect(
      classifyPr({ ...pr, createdAt: ctx.enrolledAt! }, ctx, {
        ...DEFAULT_OSS_POLICY,
        enrolmentWindow: true,
      }).qualifying,
    ).toBe(true);
  });
  it("8 and AC-OSS-03 count duplicate GitHub PRs once and exclude bots and self-owned", () =>
    expect(
      countPrs(
        [
          pr,
          pr,
          { ...pr, githubId: "2", authorIsBot: true },
          { ...pr, githubId: "3", ownerLogin: ctx.login },
        ],
        ctx,
        DEFAULT_OSS_POLICY,
      ),
    ).toMatchObject({ totalQualifying: 1, merged: 1 }));
  it("9 external is independent of bot/spam and excludes admin-disqualified readiness inputs", () => {
    expect(classifyPr({ ...pr, labels: ["spam"] }, ctx, DEFAULT_OSS_POLICY).external).toBe(true);
    expect(
      classifyPr({ ...pr, adminReason: "Trivial change" }, ctx, DEFAULT_OSS_POLICY),
    ).toMatchObject({ external: true, qualifying: false, disqualifyReason: "admin_disqualified" });
    expect(
      countPrs([{ ...pr, adminReason: "Trivial" }], ctx, DEFAULT_OSS_POLICY).mergedExternalVerified,
    ).toBe(0);
  });
  it("keeps the four counts separate and computes repositories, organisations and last PR", () => {
    const rows = [
      pr,
      { ...pr, githubId: "2", state: "open" as const, mergedAt: null },
      {
        ...pr,
        githubId: "3",
        repositoryId: "31",
        ownerGithubId: "21",
        ownerType: "User" as const,
        mergedAt: null,
        createdAt: new Date("2026-09-01"),
      },
    ];
    expect(countPrs(rows, ctx, DEFAULT_OSS_POLICY)).toEqual({
      totalQualifying: 3,
      open: 1,
      merged: 1,
      closedUnmerged: 1,
      reposCount: 2,
      orgsCount: 1,
      mergedExternalVerified: 1,
      lastPrAt: new Date("2026-09-01"),
    });
  });
});
