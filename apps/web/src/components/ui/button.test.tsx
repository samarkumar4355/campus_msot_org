import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { expectNoSeriousAxeViolations } from "../../../test/axe";
import { Button, buttonClasses } from "./button";

describe("Button", () => {
  it("renders each variant as a type=button by default", async () => {
    const { container } = render(
      <div>
        <Button>Primary</Button>
        <Button variant="secondary">Secondary</Button>
        <Button variant="ghost">Ghost</Button>
        <Button variant="danger" size="sm">
          Delete
        </Button>
      </div>,
    );
    for (const name of ["Primary", "Secondary", "Ghost", "Delete"]) {
      expect(screen.getByRole("button", { name })).toHaveAttribute("type", "button");
    }
    expect(screen.getByRole("button", { name: "Delete" }).className).toContain("bg-danger-solid");
    await expectNoSeriousAxeViolations(container);
  });

  it("activates with Enter and Space", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Save</Button>);
    await user.tab();
    expect(screen.getByRole("button", { name: "Save" })).toHaveFocus();
    await user.keyboard("{Enter}");
    await user.keyboard(" ");
    expect(onClick).toHaveBeenCalledTimes(2);
  });

  it("loading: stays focusable, announces busy, shows loading text and blocks clicks", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    const onSubmit = vi.fn((e: React.FormEvent) => {
      e.preventDefault();
    });
    render(
      <form onSubmit={onSubmit}>
        <Button type="submit" loading loadingText="Saving…" onClick={onClick}>
          Save
        </Button>
      </form>,
    );
    const button = screen.getByRole("button", { name: "Saving…" });
    expect(button).toHaveAttribute("aria-busy", "true");
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(button).not.toBeDisabled();
    expect(button.querySelector('[data-icon="spinner"]')).toHaveAttribute("aria-hidden", "true");
    await user.click(button);
    await user.tab();
    await user.keyboard("{Enter}");
    expect(onClick).not.toHaveBeenCalled();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("buttonClasses lets a className override defaults", () => {
    expect(buttonClasses("primary", "md", "px-8")).toContain("px-8");
    expect(buttonClasses("primary", "md", "px-8")).not.toContain("px-4");
  });
});
