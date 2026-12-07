import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { expectNoSeriousAxeViolations } from "../../../test/axe";
import { LeaderboardTable } from "./leaderboard-table";

import type { ProgrammingLeaderboardRow } from "@campus-msot/core/dal";

const now = new Date("2026-11-30T08:00:00.000Z");

function row(
  id: string,
  state: ProgrammingLeaderboardRow["state"],
  overrides: Partial<ProgrammingLeaderboardRow> = {},
): ProgrammingLeaderboardRow {
  return {
    studentId: id,
    profileSlug: `demo-student-${id}`,
    name: `DEMO Student ${id}`,
    campusId: "00000000-0000-4000-8000-000000000001",
    campusName: "Ghaziabad",
    batchId: "00000000-0000-4000-8000-000000000002",
    batchLabel: "2025–2029",
    sectionId: null,
    sectionLabel: null,
    accountId: null,
    handle: null,
    profileUrl: null,
    state,
    failureReason: state === "fetch_failed" ? "rate_limited" : null,
    lastSuccessAt: state === "stale" ? new Date("2026-11-20T08:00:00.000Z") : null,
    rating: null,
    maxRating: null,
    rankTitle: null,
    lastContestDelta: null,
    stars: null,
    solvedTotal: null,
    solvedEasy: null,
    solvedMedium: null,
    solvedHard: null,
    contestsCount: null,
    globalRank: null,
    streakCurrent: null,
    problemPoints: null,
    asOf: null,
    rank: null,
    own: false,
    ...overrides,
  };
}

describe("Programming leaderboard table", () => {
  it("AC-CP-02 labels distinct states, renders NULL as Not available and preserves real zero", async () => {
    const own = row("own", "manual_pending", {
      own: true,
      accountId: "00000000-0000-4000-8000-000000000003",
      handle: "demo-own",
      profileUrl: "https://www.codechef.com/users/demo-own",
      rating: 0,
      maxRating: 0,
      stars: 0,
      solvedTotal: 0,
      contestsCount: 0,
      rank: 1,
    });
    const rows = [
      row("not-linked", "not_linked"),
      row("failed", "fetch_failed", { accountId: "00000000-0000-4000-8000-000000000004" }),
      row("stale", "stale", { accountId: "00000000-0000-4000-8000-000000000005" }),
      row("unavailable", "not_available", { accountId: "00000000-0000-4000-8000-000000000006" }),
    ];
    const { container } = render(
      <LeaderboardTable platform="codechef" ownRow={own} rows={rows} now={now} />,
    );
    for (const label of [
      "Self-reported · pending",
      "Not linked",
      "Couldn't refresh",
      "Not available",
    ])
      expect(screen.getAllByText(label).length, label).toBeGreaterThan(0);
    expect(screen.getByText(/^Stale: updated /)).toBeVisible();
    expect(screen.getAllByText("0").length).toBeGreaterThanOrEqual(4);
    expect(container).not.toHaveTextContent(/null/i);
    await expectNoSeriousAxeViolations(container);
  });

  it("links member rows to /app/students/[slug] and admin/hq rows to student detail", () => {
    const own = row("own-modal", "manual_verified", {
      own: true,
      profileSlug: "demo-student-own-modal",
      handle: "demo-modal",
      profileUrl: "https://leetcode.com/u/demo-modal/",
      solvedTotal: 12,
      solvedEasy: 7,
      solvedMedium: 4,
      solvedHard: 1,
      problemPoints: 18,
      rank: 2,
    });
    const { rerender } = render(
      <LeaderboardTable platform="leetcode" ownRow={own} rows={[]} now={now} />,
    );
    expect(screen.getByRole("link", { name: "DEMO Student own-modal" })).toHaveAttribute(
      "href",
      "/app/students/demo-student-own-modal",
    );
    expect(screen.queryByText(/arrives in Phase 20/)).toBeNull();

    rerender(<LeaderboardTable platform="leetcode" rows={[own]} now={now} zone="admin" />);
    expect(screen.getByRole("link", { name: "DEMO Student own-modal" })).toHaveAttribute(
      "href",
      "/admin/students/own-modal",
    );
  });
});
