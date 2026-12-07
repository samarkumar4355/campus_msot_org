import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { expectNoSeriousAxeViolations } from "../../../test/axe";
import { CampusOverviewView } from "./campus-overview";

import type { CampusOverview } from "@campus-msot/core/dal";

const campusId = "11111111-1111-4111-8111-111111111111";
const batchId = "22222222-2222-4222-8222-222222222222";
const data: CampusOverview = {
  campusId,
  students: { total: 4, active: 2, inactive: 1, invited: 1 },
  profiles: {
    total: 3,
    complete: 1,
    percent: 33.3,
    missingGithub: 1,
    missingLinkedin: 1,
    missingResume: 2,
    missingLeetcode: 1,
  },
  readiness: {
    average: 60,
    ready: 1,
    almost: 0,
    needsWork: 1,
    unscored: 0,
    batches: [{ batchId, label: "DEMO 2026", ready: 1, almost: 0, needsWork: 1, unscored: 0 }],
  },
  coding: { total: 2, platforms: [{ platform: "leetcode", linked: 1, percent: 50 }], leaders: [] },
  oss: {
    open: 1,
    merged: 2,
    closed: 0,
    synced: 1,
    contributors: 1,
    pendingDisqualifications: null,
  },
  verification: { pending: 2, oldestDays: 8, olderThanSeven: 1 },
  schedule: { deadlines: 0, events: 0, opportunities: [], upcomingEvents: [] },
  followup: { count: 1 },
  activity: { count: 0, recent: [] },
};

describe("campus overview presentation", () => {
  it("renders every panel, accessible text equivalents, real zeros and unavailable states with working drill-down URLs", async () => {
    const { container } = render(
      <CampusOverviewView data={data} campusName="DEMO Campus" zone="admin" />,
    );
    for (const name of [
      "Students",
      "Profile completion",
      "Readiness",
      "Coding participation",
      "Open source",
      "Verification",
      "Opportunities and events",
      "Follow-up",
      "Activity",
    ]) {
      expect(screen.getByRole("heading", { name })).toBeInTheDocument();
    }
    const table = within(screen.getByRole("region", { name: "Batch readiness figures" })).getByRole(
      "table",
    );
    expect(table).toHaveTextContent("DEMO 2026");
    expect(table).toHaveTextContent("Needs Work");
    expect(screen.getByRole("link", { name: "View older than 7 days" })).toHaveAttribute(
      "href",
      "/admin/verification?status=pending&olderThan=7",
    );
    expect(screen.getByRole("link", { name: "View missing resume" })).toHaveAttribute(
      "href",
      "/admin/students?completion=missing_resume",
    );
    expect(screen.getByRole("link", { name: "View students needing follow-up" })).toHaveAttribute(
      "href",
      "/admin/followup",
    );
    expect(screen.getByRole("link", { name: "View campus actions in 30 days" })).toHaveAttribute(
      "href",
      "/admin/activity?recentDays=30",
    );
    expect(container.querySelector('[data-overview-tile="oss-closed"] data')).toHaveTextContent(
      "0",
    );
    expect(
      container.querySelector('[data-overview-tile="oss-disqualifications"]'),
    ).toHaveTextContent("Not available");
    expect(
      screen.getByText("Disqualifications take effect immediately; there is no pending queue."),
    ).toBeInTheDocument();
    expect(screen.getByText("No campus activity in the last 30 days.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "View upcoming events" })).toHaveAttribute(
      "href",
      "/admin/events?upcoming=true",
    );
    expect(screen.getByRole("link", { name: "View deadlines in 7 days" })).toHaveAttribute(
      "href",
      "/admin/opportunities?status=published&deadlineWithinDays=7&sort=deadline&dir=asc",
    );
    await expectNoSeriousAxeViolations(container);
  });

  it("keeps every HQ drill-down inside the selected campus and provides no mutation controls", () => {
    const { container } = render(
      <CampusOverviewView data={data} campusName="DEMO Campus" zone="hq" />,
    );
    expect(screen.getByText("Mirai HQ · Read-only campus view")).toBeInTheDocument();
    const links = container.querySelectorAll<HTMLAnchorElement>("a");
    for (const link of links) {
      const href = link.getAttribute("href");
      if (href?.startsWith("#")) continue;
      expect(href).toMatch(/^\/hq\//);
      expect(new URL(href!, "https://example.test").searchParams.get("campusId")).toBe(campusId);
    }
    expect(container.querySelector("form, button")).toBeNull();
  });
});
