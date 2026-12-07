import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import { expectNoSeriousAxeViolations } from "../../../test/axe";
import { Button } from "./button";
import { ConfirmDialog } from "./confirm-dialog";
import { DialogClose, Drawer, Modal } from "./modal";

describe("Modal", () => {
  function Example() {
    return (
      <>
        <Button>Before</Button>
        <Modal
          trigger={<Button>Edit profile</Button>}
          title="Edit profile"
          description="Changes are visible to members."
          footer={
            <DialogClose asChild>
              <Button variant="secondary">Done</Button>
            </DialogClose>
          }
        >
          <input aria-label="Display name" />
        </Modal>
      </>
    );
  }

  it("opens from the keyboard, traps focus, closes on Escape and restores focus", async () => {
    const user = userEvent.setup();
    render(<Example />);
    const trigger = screen.getByRole("button", { name: "Edit profile" });
    trigger.focus();
    await user.keyboard("{Enter}");

    const dialog = await screen.findByRole("dialog", { name: "Edit profile" });
    expect(dialog).toHaveAccessibleDescription("Changes are visible to members.");
    expect(dialog.contains(document.activeElement)).toBe(true);

    // Tab and Shift+Tab many times: focus never leaves the dialog.
    for (let i = 0; i < 6; i++) {
      await user.tab();
      expect(dialog.contains(document.activeElement)).toBe(true);
    }
    for (let i = 0; i < 6; i++) {
      await user.tab({ shift: true });
      expect(dialog.contains(document.activeElement)).toBe(true);
    }
    await expectNoSeriousAxeViolations(document.body);

    await user.keyboard("{Escape}");
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    expect(trigger).toHaveFocus();
  });

  it("closes from the Close button and from a DialogClose in the footer", async () => {
    const user = userEvent.setup();
    render(<Example />);
    const trigger = screen.getByRole("button", { name: "Edit profile" });
    await user.click(trigger);
    await user.click(await screen.findByRole("button", { name: "Close" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    expect(trigger).toHaveFocus();

    await user.click(trigger);
    await user.click(await screen.findByRole("button", { name: "Done" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
  });

  it("supports a screen-reader-only title and controlled state", async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    render(
      <Modal open onOpenChange={onOpenChange} title="Preview" hideTitle>
        <p>Body</p>
      </Modal>,
    );
    expect(screen.getByRole("dialog", { name: "Preview" })).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});

describe("Drawer", () => {
  it("renders on the requested side, traps focus and restores it", async () => {
    const user = userEvent.setup();
    render(
      <Drawer side="bottom" trigger={<Button>Filters</Button>} title="Filters">
        <button type="button">Apply</button>
      </Drawer>,
    );
    const trigger = screen.getByRole("button", { name: "Filters" });
    trigger.focus();
    await user.keyboard(" ");
    const dialog = await screen.findByRole("dialog", { name: "Filters" });
    expect(dialog).toHaveAttribute("data-side", "bottom");
    for (let i = 0; i < 4; i++) {
      await user.tab();
      expect(dialog.contains(document.activeElement)).toBe(true);
    }
    await expectNoSeriousAxeViolations(document.body);
    await user.keyboard("{Escape}");
    await waitFor(() => {
      expect(trigger).toHaveFocus();
    });
  });
});

describe("ConfirmDialog", () => {
  it("is an alertdialog that focuses Cancel first and restores focus on cancel", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    render(
      <ConfirmDialog
        trigger={<Button variant="danger">Revoke sessions</Button>}
        title="Revoke all sessions?"
        description="You will be signed out on every device."
        confirmLabel="Revoke"
        onConfirm={onConfirm}
      />,
    );
    const trigger = screen.getByRole("button", { name: "Revoke sessions" });
    await user.click(trigger);
    const dialog = await screen.findByRole("alertdialog", { name: "Revoke all sessions?" });
    expect(dialog).toHaveAccessibleDescription("You will be signed out on every device.");
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
    await expectNoSeriousAxeViolations(document.body);

    await user.keyboard("{Enter}");
    await waitFor(() => {
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    });
    expect(onConfirm).not.toHaveBeenCalled();
    expect(trigger).toHaveFocus();
  });

  it("shows loading while an async confirm runs, then closes", async () => {
    const user = userEvent.setup();
    let resolve: () => void = () => undefined;
    const onConfirm = vi.fn(
      () =>
        new Promise<void>((r) => {
          resolve = r;
        }),
    );
    render(
      <ConfirmDialog
        defaultOpen
        title="Delete draft?"
        description="The draft is removed permanently."
        confirmLabel="Delete"
        onConfirm={onConfirm}
      />,
    );
    await user.click(screen.getByRole("button", { name: "Delete" }));
    expect(screen.getByRole("button", { name: "Delete" })).toHaveAttribute("aria-busy", "true");
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
    await user.keyboard("{Escape}");
    expect(screen.getByRole("alertdialog")).toBeInTheDocument(); // cannot close mid-action
    resolve();
    await waitFor(() => {
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    });
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("stays open when onConfirm rejects", async () => {
    const user = userEvent.setup();
    function Controlled() {
      const [open, setOpen] = useState(true);
      return (
        <ConfirmDialog
          open={open}
          onOpenChange={setOpen}
          tone="primary"
          title="Publish?"
          description="Members will see it."
          confirmLabel="Publish"
          onConfirm={() => Promise.reject(new Error("network"))}
        />
      );
    }
    render(<Controlled />);
    await user.click(screen.getByRole("button", { name: "Publish" }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Publish" })).not.toHaveAttribute("aria-busy");
    });
    expect(screen.getByRole("alertdialog", { name: "Publish?" })).toBeInTheDocument();
  });
});
