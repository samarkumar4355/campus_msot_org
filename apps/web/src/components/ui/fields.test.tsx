import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { expectNoSeriousAxeViolations } from "../../../test/axe";
import { Checkbox, Input, RadioGroup, Select, Textarea } from "./fields";
import { FormField } from "./form-field";

function describedText(el: HTMLElement): string {
  return (el.getAttribute("aria-describedby") ?? "")
    .split(" ")
    .filter(Boolean)
    .map((id) => document.getElementById(id)?.textContent ?? `<missing #${id}>`)
    .join(" | ");
}

describe("text fields", () => {
  it("Input: visible label, hint and error linked through aria-describedby", async () => {
    const { container } = render(
      <Input
        name="email"
        label="Official email"
        hint="Use your campus address."
        error="Enter a valid email address."
        required
      />,
    );
    const input = screen.getByRole("textbox", { name: /Official email/ });
    expect(input).toBeRequired();
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(describedText(input)).toBe(
      "Use your campus address. | Error: Enter a valid email address.",
    );
    expect(screen.getByText("(required)")).toBeVisible();
    await expectNoSeriousAxeViolations(container);
  });

  it("Input without hint or error has no describedby and is not invalid", () => {
    render(<Input name="q" label="Search" />);
    const input = screen.getByRole("textbox", { name: "Search" });
    expect(input).not.toHaveAttribute("aria-describedby");
    expect(input).not.toHaveAttribute("aria-invalid");
  });

  it("Textarea supports multiple errors and typing", async () => {
    const user = userEvent.setup();
    render(<Textarea name="bio" label="Bio" error={["Too long.", "Contains a link."]} />);
    const textarea = screen.getByRole("textbox", { name: "Bio" });
    expect(describedText(textarea)).toBe("Error: Too long.Error: Contains a link.");
    await user.type(textarea, "Hello");
    expect(textarea).toHaveValue("Hello");
  });

  it("Select: native options, placeholder and keyboard selection", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const { container } = render(
      <Select
        name="campus"
        label="Campus"
        hint="Where you study."
        placeholder="Choose a campus"
        options={[
          { value: "a", label: "Campus A" },
          { value: "b", label: "Campus B" },
        ]}
        onChange={onChange}
      />,
    );
    const select = screen.getByRole("combobox", { name: "Campus" });
    expect(describedText(select)).toBe("Where you study.");
    await user.selectOptions(select, "b");
    expect(select).toHaveValue("b");
    expect(onChange).toHaveBeenCalled();
    await expectNoSeriousAxeViolations(container);
  });

  it("FormField wires a custom control", () => {
    render(
      <FormField label="Handle" hint="Without the @." error="Taken.">
        {(control) => <input {...control} name="handle" />}
      </FormField>,
    );
    const input = screen.getByRole("textbox", { name: "Handle" });
    expect(describedText(input)).toBe("Without the @. | Error: Taken.");
  });
});

describe("choice fields", () => {
  it("Checkbox toggles with Space and links its hint and error", async () => {
    const user = userEvent.setup();
    const { container } = render(
      <Checkbox
        name="consent"
        label="Show my profile"
        hint="Visible to members."
        error="Required."
      />,
    );
    const checkbox = screen.getByRole("checkbox", { name: "Show my profile" });
    expect(describedText(checkbox)).toBe("Visible to members. | Error: Required.");
    expect(checkbox).toHaveAttribute("aria-invalid", "true");
    await user.tab();
    expect(checkbox).toHaveFocus();
    await user.keyboard(" ");
    expect(checkbox).toBeChecked();
    await expectNoSeriousAxeViolations(container);
  });

  it("RadioGroup: legend names the group, arrow keys move the selection", async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    const { container } = render(
      <RadioGroup
        name="visibility"
        label="Profile visibility"
        hint="You can change this later."
        error="Choose one."
        defaultValue="members"
        onValueChange={onValueChange}
        options={[
          { value: "members", label: "Members", hint: "Signed-in students" },
          { value: "campus", label: "My campus" },
          { value: "private", label: "Only me" },
        ]}
      />,
    );
    const group = screen.getByRole("group", { name: "Profile visibility" });
    expect(describedText(group)).toBe("You can change this later. | Error: Choose one.");
    const members = screen.getByRole("radio", { name: "Members" });
    expect(describedText(members)).toContain("Signed-in students");
    expect(members).toBeChecked();

    await user.tab();
    expect(members).toHaveFocus();
    await user.keyboard("{ArrowDown}");
    expect(screen.getByRole("radio", { name: "My campus" })).toBeChecked();
    expect(onValueChange).toHaveBeenLastCalledWith("campus");
    await expectNoSeriousAxeViolations(container);
  });

  it("RadioGroup controlled value", async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(
      <RadioGroup
        name="v"
        label="Pick"
        value="a"
        onValueChange={onValueChange}
        options={[
          { value: "a", label: "A" },
          { value: "b", label: "B" },
        ]}
      />,
    );
    await user.click(screen.getByRole("radio", { name: "B" }));
    expect(onValueChange).toHaveBeenCalledWith("b");
    expect(screen.getByRole("radio", { name: "A" })).toBeChecked();
  });
});
