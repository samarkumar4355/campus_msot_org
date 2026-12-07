import { render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AUDIT_LIST, FOLLOWUP_LIST } from "@campus-msot/core/list";

import { expectNoSeriousAxeViolations } from "../../../test/axe";
import { AuditView, FollowupView, TeamView } from "./operational-views";

const router = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn((input: RequestInfo | URL): Promise<Response> => {
      const href =
        typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const listKey = href.match(/exports\/([^/]+)\/options/)?.[1];
      if (!listKey) throw new Error("Unexpected export request in presentation test.");
      return Promise.resolve(
        Response.json({
          listKey,
          formats: ["csv", "pdf"],
          columns: [{ key: "name", header: "Name", sensitive: false }],
        }),
      );
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

describe("operational views", () => {
  it("renders one student with next steps, permitted reason filters, export and paging", async () => {
    const { container } = render(
      <FollowupView
        query={FOLLOWUP_LIST.defaults()}
        batches={[]}
        reasonCodes={["incomplete_profile"]}
        data={{
          total: 26,
          rows: [
            {
              id: "00000000-0000-4000-8000-000000000001",
              campusId: "00000000-0000-4000-8000-000000000002",
              fullName: "DEMO Student",
              rollNo: "DEMO-1",
              batch: null,
              reasons: [
                {
                  code: "incomplete_profile",
                  detail: "Required profile fields",
                  nextStep: "Complete missing fields.",
                },
              ],
            },
          ],
        }}
      />,
    );
    expect(screen.getByLabelText("Reason")).not.toHaveTextContent(/attendance|backlogs/u);
    expect(screen.getByText("Complete missing fields.")).toBeVisible();
    expect(screen.getByRole("link", { name: "Export follow-up CSV" })).toHaveAttribute(
      "href",
      "/api/v1/exports/followup.csv?",
    );
    expect(screen.getByRole("link", { name: "Next page" })).toHaveAttribute(
      "href",
      "/admin/followup?page=2",
    );
    expect(await screen.findByRole("button", { name: /^Export PDF$/u })).toBeVisible();
    await expectNoSeriousAxeViolations(container);
  });
  it("shows title, timestamps and unknown values without grant mutation controls", async () => {
    const { container } = render(
      <TeamView
        rows={[
          {
            id: "demo-grant",
            userId: "demo-user",
            name: "DEMO Manager",
            title: "campus_manager",
            lastLogin: null,
            lastActivity: "2026-12-03T04:00:00Z",
          },
        ]}
      />,
    );
    const table = screen.getByRole("table");
    expect(within(table).getAllByRole("columnheader")).toHaveLength(4);
    expect(table).toHaveTextContent("Campus Manager");
    expect(table).toHaveTextContent("Not recorded");
    expect(screen.queryByRole("button", { name: /grant|revoke|invite/iu })).not.toBeInTheDocument();
    expect(await screen.findByRole("button", { name: /^Export PDF$/u })).toBeVisible();
    await expectNoSeriousAxeViolations(container);
  });
  it("renders projected audit diffs, a redaction notice, filters and honest empty state", async () => {
    const { container, unmount } = render(
      <AuditView
        query={AUDIT_LIST.fromSearchParams(new URLSearchParams("recentDays=30"))}
        data={{
          total: 1,
          rows: [
            {
              id: "demo-audit",
              at: "2026-12-03T04:00:00Z",
              actorId: null,
              actor: "System",
              action: "academic.update",
              entityType: "academic_cell",
              entityId: null,
              campusId: null,
              campus: null,
              before: null,
              after: null,
              redacted: true,
            },
          ],
        }}
      />,
    );
    expect(screen.getByText("Sensitive values hidden.")).toBeVisible();
    expect(container.querySelector('input[name="recentDays"]')).toHaveValue("30");
    expect(screen.getByRole("link", { name: "Export audit CSV" })).toHaveAttribute(
      "href",
      "/api/v1/exports/audit.csv?recentDays=30",
    );
    expect(screen.getAllByText("No visible values")).toHaveLength(2);
    expect(screen.queryByLabelText("Campus")).not.toBeInTheDocument();
    expect(await screen.findByRole("button", { name: /^Export PDF$/u })).toBeVisible();
    await expectNoSeriousAxeViolations(container);
    unmount();
    render(<AuditView query={AUDIT_LIST.defaults()} data={{ total: 0, rows: [] }} hq />);
    expect(screen.getByLabelText("Campus")).toBeVisible();
    expect(screen.getByText("No audit entries match these filters.")).toBeVisible();
  });
});
