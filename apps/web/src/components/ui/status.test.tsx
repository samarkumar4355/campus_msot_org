import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import Link from "next/link";
import { describe, expect, it, vi } from "vitest";

import { expectNoSeriousAxeViolations } from "../../../test/axe";
import { DATA_STATES, DataStateBadge, type DataState } from "./data-state-badge";
import { ErrorState } from "./error-state";
import {
  EmptyState,
  LoadingRegion,
  PermissionDenied,
  Skeleton,
  SkeletonText,
  StatTile,
} from "./feedback";
import { STATUS_TONES, StatusChip, type StatusTone } from "./status-chip";

describe("StatusChip", () => {
  it.each(Object.keys(STATUS_TONES) as StatusTone[])("%s: icon + text + tone colours", (tone) => {
    render(<StatusChip tone={tone}>Label {tone}</StatusChip>);
    const chip = screen.getByText(`Label ${tone}`).closest("[data-tone]");
    expect(chip).toHaveAttribute("data-tone", tone);
    expect(chip?.querySelector("svg[aria-hidden='true']")).not.toBeNull();
    const { fg, bg, border } = STATUS_TONES[tone].classes;
    expect(chip?.className).toContain(fg);
    expect(chip?.className).toContain(bg);
    expect(chip?.className).toContain(border);
  });
});

describe("DataStateBadge", () => {
  const now = new Date("2026-11-27T08:35:00Z");
  const expected: Record<DataState, string> = {
    not_linked: "Not linked",
    pending_first_sync: "Syncing…",
    ok: "Updated 3 hours ago",
    stale: "Stale: updated 5 days ago",
    fetch_failed: "Couldn't refresh",
    not_found: "Profile not found: check your handle",
    private: "Private on platform",
    not_available: "Not available",
    manual_pending: "Self-reported · pending",
    manual_verified: "Verified by campus team on 12 Nov",
  };
  const at: Partial<Record<DataState, string>> = {
    ok: "2026-11-27T05:35:00Z",
    stale: "2026-11-22T08:35:00Z",
    fetch_failed: "2026-11-25T08:35:00Z",
    manual_verified: "2026-11-12T06:00:00Z",
  };

  it("covers every plan.md §12.6 state", () => {
    expect(Object.keys(expected).sort()).toEqual([...DATA_STATES].sort());
  });

  it.each(DATA_STATES)("%s renders its label", (state) => {
    render(<DataStateBadge state={state} at={at[state]} now={now} />);
    expect(screen.getByText(expected[state])).toBeInTheDocument();
  });

  it("puts the absolute time and failure reason in a tooltip and in screen-reader text", async () => {
    const user = userEvent.setup();
    const { container } = render(
      <DataStateBadge state="fetch_failed" at={at.fetch_failed} reason="Rate limited" now={now} />,
    );
    const details = "Reason: Rate limited · Last updated 25 Nov 2026, 2:05 pm IST";
    expect(container).toHaveTextContent(`Couldn't refresh (${details})`);
    await user.tab();
    expect(container.querySelector("[data-state='fetch_failed']")).toHaveFocus();
    expect(await screen.findByRole("tooltip")).toHaveTextContent(details);
    await expectNoSeriousAxeViolations(container);
  });

  it("is not focusable when there are no details", () => {
    const { container } = render(<DataStateBadge state="not_linked" />);
    expect(container.querySelector("[tabindex]")).toBeNull();
  });
});

describe("StatTile", () => {
  it("formats numbers with tabular numerals and shows Not available (never 0) for null", async () => {
    const { container } = render(
      <div>
        <StatTile
          label="Problems solved"
          value={1234}
          unit="problems"
          description="All platforms"
        />
        <StatTile label="Contest rating" value={null} />
        <StatTile label="Zero is real" value={0} />
      </div>,
    );
    const solved = screen.getByText("1,234");
    expect(solved.tagName).toBe("DATA");
    expect(solved).toHaveAttribute("value", "1234");
    expect(solved.className).toContain("tabular-nums");
    expect(screen.getByText("Not available")).toBeInTheDocument();
    expect(screen.getByText("0")).toBeInTheDocument();
    await expectNoSeriousAxeViolations(container);
  });
});

describe("EmptyState, ErrorState, PermissionDenied", () => {
  it("EmptyState gives the reason and the next action", async () => {
    const { container } = render(
      <EmptyState
        title="No verified projects yet"
        description="Projects appear here after the campus team verifies them."
        action={<Link href="/app/work/new">Submit your first project</Link>}
      />,
    );
    expect(screen.getByRole("region", { name: "No verified projects yet" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Submit your first project" })).toBeInTheDocument();
    await expectNoSeriousAxeViolations(container);
  });

  it("ErrorState announces, retries from the keyboard and shows the request ID", async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    const { container } = render(<ErrorState onRetry={onRetry} requestId="req_01JDEMO" />);
    expect(screen.getByRole("alert")).toHaveTextContent("We couldn't load this");
    expect(screen.getByText("req_01JDEMO")).toBeInTheDocument();
    await user.tab();
    await user.keyboard("{Enter}");
    expect(onRetry).toHaveBeenCalledTimes(1);
    await expectNoSeriousAxeViolations(container);
  });

  it("ErrorState without onRetry has no button", () => {
    render(<ErrorState />);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("PermissionDenied explains who can see it and renders nothing else", async () => {
    const { container } = render(
      <PermissionDenied whoCanSee="Campus admins of this campus and the HQ team." />,
    );
    expect(screen.getByRole("region", { name: "You don't have access to this" })).toHaveTextContent(
      "Visible to: Campus admins of this campus and the HQ team.",
    );
    await expectNoSeriousAxeViolations(container);
  });
});

describe("Skeleton", () => {
  it("skeletons are hidden from assistive tech; LoadingRegion announces once", () => {
    render(
      <LoadingRegion label="students">
        <Skeleton className="h-8" />
        <SkeletonText lines={2} />
      </LoadingRegion>,
    );
    const status = screen.getByRole("status");
    expect(status).toHaveAttribute("aria-busy", "true");
    expect(status).toHaveTextContent("Loading students…");
    for (const el of status.querySelectorAll("[data-skeleton]")) {
      expect(el.closest("[aria-hidden='true']")).not.toBeNull();
    }
  });
});
