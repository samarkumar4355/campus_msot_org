import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";

import { expectNoSeriousAxeViolations } from "../../../test/axe";
import { ThemeToggle } from "./theme-toggle";

afterEach(() => {
  localStorage.clear();
  document.documentElement.className = "";
});

describe("ThemeToggle", () => {
  it("exposes the preference with aria-pressed and applies it from the keyboard", async () => {
    const user = userEvent.setup();
    const { container } = render(<ThemeToggle />);
    expect(screen.getByRole("group", { name: "Colour theme" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "System" })).toHaveAttribute("aria-pressed", "true");

    await user.tab();
    await user.tab();
    await user.tab();
    expect(screen.getByRole("button", { name: "Dark" })).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(document.documentElement).toHaveClass("dark");
    expect(document.documentElement.style.colorScheme).toBe("dark");
    expect(localStorage.getItem("theme")).toBe("dark");
    expect(screen.getByRole("button", { name: "Dark" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "System" })).toHaveAttribute("aria-pressed", "false");

    await user.click(screen.getByRole("button", { name: "System" }));
    expect(localStorage.getItem("theme")).toBeNull();
    expect(document.documentElement).not.toHaveClass("dark"); // jsdom stub: system is light
    await expectNoSeriousAxeViolations(container);
  });
});
