import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { expectNoSeriousAxeViolations } from "../../../test/axe";
import { Button } from "./button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./dropdown-menu";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./tabs";
import { Toaster, useToast } from "./toast";
import { Tooltip } from "./tooltip";

describe("DropdownMenu", () => {
  function Example({ onEdit, onDelete }: { onEdit: () => void; onDelete: () => void }) {
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="secondary">Row actions</Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuLabel>Student</DropdownMenuLabel>
          <DropdownMenuItem onSelect={onEdit}>Edit</DropdownMenuItem>
          <DropdownMenuItem disabled>Transfer</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem tone="danger" onSelect={onDelete}>
            Deactivate
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    );
  }

  it("opens with the keyboard, moves with arrows (skipping disabled), selects with Enter", async () => {
    const user = userEvent.setup();
    const onEdit = vi.fn();
    const onDelete = vi.fn();
    render(<Example onEdit={onEdit} onDelete={onDelete} />);
    const trigger = screen.getByRole("button", { name: "Row actions" });
    expect(trigger).toHaveAttribute("aria-haspopup", "menu");
    trigger.focus();
    await user.keyboard("{Enter}");

    const menu = await screen.findByRole("menu");
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    await waitFor(() => {
      expect(screen.getByRole("menuitem", { name: "Edit" })).toHaveFocus();
    });
    await user.keyboard("{ArrowDown}");
    expect(screen.getByRole("menuitem", { name: "Deactivate" })).toHaveFocus();
    await expectNoSeriousAxeViolations(menu);
    await user.keyboard("{Enter}");
    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(onEdit).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    });
    expect(trigger).toHaveFocus();
  });

  it("closes on Escape and returns focus to the trigger", async () => {
    const user = userEvent.setup();
    render(<Example onEdit={vi.fn()} onDelete={vi.fn()} />);
    const trigger = screen.getByRole("button", { name: "Row actions" });
    trigger.focus();
    await user.keyboard("{ArrowDown}");
    await screen.findByRole("menu");
    await user.keyboard("{Escape}");
    await waitFor(() => {
      expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    });
    expect(trigger).toHaveFocus();
  });
});

describe("Tabs", () => {
  it("follows the tabs pattern: arrows move and activate, Home/End jump, Tab enters the panel", async () => {
    const user = userEvent.setup();
    const { container } = render(
      <Tabs defaultValue="overview">
        <TabsList aria-label="Student sections">
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="programming">Programming</TabsTrigger>
          <TabsTrigger value="oss">Open Source</TabsTrigger>
        </TabsList>
        <TabsContent value="overview">Overview panel</TabsContent>
        <TabsContent value="programming">Programming panel</TabsContent>
        <TabsContent value="oss">Open source panel</TabsContent>
      </Tabs>,
    );
    expect(screen.getByRole("tablist", { name: "Student sections" })).toBeInTheDocument();
    const overview = screen.getByRole("tab", { name: "Overview" });
    expect(overview).toHaveAttribute("aria-selected", "true");

    await user.tab();
    expect(overview).toHaveFocus();
    await user.keyboard("{ArrowRight}");
    const programming = screen.getByRole("tab", { name: "Programming" });
    expect(programming).toHaveFocus();
    expect(programming).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tabpanel", { name: "Programming" })).toHaveTextContent(
      "Programming panel",
    );
    await user.keyboard("{End}");
    expect(screen.getByRole("tab", { name: "Open Source" })).toHaveFocus();
    await user.keyboard("{Home}");
    expect(overview).toHaveFocus();
    await user.keyboard("{ArrowLeft}");
    expect(screen.getByRole("tab", { name: "Open Source" })).toHaveFocus();

    await user.tab();
    expect(screen.getByRole("tabpanel")).toHaveFocus();
    await expectNoSeriousAxeViolations(container);
  });
});

describe("Tooltip", () => {
  it("opens on keyboard focus, describes the trigger and closes on Escape", async () => {
    const user = userEvent.setup();
    render(
      <Tooltip content="Last updated 27 Nov 2026, 2:05 pm IST" delayDuration={0}>
        <button type="button">Codeforces</button>
      </Tooltip>,
    );
    await user.tab();
    const trigger = screen.getByRole("button", { name: "Codeforces" });
    expect(trigger).toHaveFocus();
    const tooltip = await screen.findByRole("tooltip");
    expect(tooltip).toHaveTextContent("Last updated 27 Nov 2026, 2:05 pm IST");
    expect(trigger).toHaveAccessibleDescription("Last updated 27 Nov 2026, 2:05 pm IST");
    await user.keyboard("{Escape}");
    await waitFor(() => {
      expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
    });
  });
});

describe("Toast", () => {
  function Trigger() {
    const toast = useToast();
    return (
      <>
        <Button
          onClick={() => {
            toast({
              title: "Profile saved",
              description: "Members see the change now.",
              tone: "success",
            });
          }}
        >
          Save
        </Button>
        <Button
          onClick={() => {
            toast({ title: "Sync failed", tone: "danger" });
          }}
        >
          Fail
        </Button>
      </>
    );
  }

  it("shows titled toasts with icon and text, dismissible from the keyboard", async () => {
    const user = userEvent.setup();
    render(
      <Toaster>
        <Trigger />
      </Toaster>,
    );
    await user.click(screen.getByRole("button", { name: "Save" }));
    const title = await screen.findByText("Profile saved");
    const toast = title.closest("li");
    expect(toast).not.toBeNull();
    expect(toast).toHaveTextContent("Members see the change now.");
    expect(toast?.querySelector('[data-icon="check-circle"]')).not.toBeNull();
    expect(screen.getByRole("region", { name: /Notifications/ })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Fail" }));
    expect(await screen.findByText("Sync failed")).toBeInTheDocument();

    const dismiss = screen.getAllByRole("button", { name: "Dismiss notification" })[0];
    expect(dismiss).toBeDefined();
    dismiss?.focus();
    await user.keyboard("{Enter}");
    await act(async () => {
      await new Promise((r) => setTimeout(r, 250));
    });
    expect(screen.queryByText("Profile saved")).not.toBeInTheDocument();
    expect(screen.getByText("Sync failed")).toBeInTheDocument();
  });

  it("useToast outside a Toaster throws a clear error", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(() => render(<Trigger />)).toThrow("useToast must be used inside <Toaster>");
    spy.mockRestore();
  });
});
