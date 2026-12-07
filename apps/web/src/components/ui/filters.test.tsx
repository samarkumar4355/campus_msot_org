import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { expectNoSeriousAxeViolations } from "../../../test/axe";
import { AppliedFilterChips, FilterBar, FilterDrawer, type AppliedFilter } from "./filters";

function applied(onRemove = vi.fn()): AppliedFilter[] {
  return [
    { key: "campus", label: "Campus: A", onRemove },
    { key: "status:active", label: "Status: active", onRemove },
  ];
}

describe("AppliedFilterChips", () => {
  it("removes one filter or clears all; renders nothing when empty", async () => {
    const user = userEvent.setup();
    const onRemove = vi.fn();
    const onClearAll = vi.fn();
    const { container, rerender } = render(
      <AppliedFilterChips filters={applied(onRemove)} onClearAll={onClearAll} />,
    );
    await user.click(screen.getByRole("button", { name: "Remove filter Campus: A" }));
    expect(onRemove).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole("button", { name: "Clear all" }));
    expect(onClearAll).toHaveBeenCalledTimes(1);
    await expectNoSeriousAxeViolations(container);

    rerender(<AppliedFilterChips filters={[]} onClearAll={onClearAll} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe("FilterBar", () => {
  it("is a labelled, collapsible panel hidden below 640 px", async () => {
    const user = userEvent.setup();
    render(
      <FilterBar applied={applied()} onClearAll={vi.fn()}>
        <label>
          Campus <select />
        </label>
      </FilterBar>,
    );
    const region = screen.getByRole("region", { name: "Filters" });
    expect(region.className).toContain("hidden");
    expect(region.className).toContain("sm:flex");
    const toggle = within(region).getByRole("button", { name: /Filters \(2 applied\)/ });
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("combobox", { name: "Campus" })).toBeVisible();
    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("combobox", { name: "Campus" })).toBeNull();
  });
});

describe("FilterDrawer", () => {
  it("opens a bottom sheet with the controls, chips, Clear all and Show results", async () => {
    const user = userEvent.setup();
    const onClearAll = vi.fn();
    render(
      <FilterDrawer applied={applied()} onClearAll={onClearAll}>
        <label>
          Campus <select />
        </label>
      </FilterDrawer>,
    );
    // Chip row is visible outside the sheet too.
    expect(
      screen.getByRole("button", { name: "Remove filter Status: active" }),
    ).toBeInTheDocument();
    const trigger = screen.getByRole("button", { name: "Filters (2)" });
    await user.click(trigger);
    const sheet = await screen.findByRole("dialog", { name: "Filters" });
    expect(sheet).toHaveAttribute("data-side", "bottom");
    expect(within(sheet).getByRole("combobox", { name: "Campus" })).toBeInTheDocument();
    await user.click(within(sheet).getAllByRole("button", { name: "Clear all" })[0]!);
    expect(onClearAll).toHaveBeenCalled();
    await user.click(within(sheet).getByRole("button", { name: "Show results" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    expect(trigger).toHaveFocus();
  });
});
