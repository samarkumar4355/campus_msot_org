import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useActionState } from "react";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { expectNoSeriousAxeViolations } from "../../../test/axe";
import { Input } from "./fields";
import { FormStatusMessage, SubmitButton } from "./form";

import {
  fieldError,
  initialFormState,
  parseForm,
  submittedValue,
  type FormState,
} from "@/lib/form-state";

const schema = z.object({
  name: z.string().trim().min(1, "Enter your name."),
  website: z.string().startsWith("https://", "Use a link starting with https://."),
});

let release: (() => void) | undefined;

/** Stands in for a server action: same signature, validates with parseForm. */
async function saveAction(_prev: FormState, formData: FormData): Promise<FormState> {
  await new Promise<void>((resolve) => {
    release = resolve;
  });
  const parsed = parseForm(schema, formData);
  if (!parsed.ok) return parsed.state;
  return { status: "success", message: `Saved ${parsed.data.name}.` };
}

function ProfileForm() {
  const [state, formAction] = useActionState(saveAction, initialFormState);
  return (
    <form action={formAction} noValidate>
      <FormStatusMessage state={state} fieldLabels={{ name: "Name", website: "Website" }} />
      <Input
        id="name"
        name="name"
        label="Name"
        error={fieldError(state, "name")}
        defaultValue={submittedValue(state, "name")}
      />
      <Input
        id="website"
        name="website"
        label="Website"
        error={fieldError(state, "website")}
        defaultValue={submittedValue(state, "website")}
      />
      <SubmitButton>Save</SubmitButton>
    </form>
  );
}

describe("server-action form pattern", () => {
  it("shows pending state, then announces and links field errors, keeping values", async () => {
    const user = userEvent.setup();
    const { container } = render(<ProfileForm />);
    await user.type(screen.getByRole("textbox", { name: "Website" }), "http://example.com");
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Save" })).toHaveAttribute("aria-busy", "true");
    });
    release?.();

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Please correct the highlighted fields.");
    await waitFor(() => {
      expect(alert).toHaveFocus();
    });
    expect(screen.getByRole("link", { name: "Name: Enter your name." })).toHaveAttribute(
      "href",
      "#name",
    );
    const website = screen.getByRole("textbox", { name: "Website" });
    expect(website).toHaveValue("http://example.com");
    expect(website).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByRole("textbox", { name: "Name" })).toHaveAccessibleDescription(
      "Error: Enter your name.",
    );
    await expectNoSeriousAxeViolations(container);
  });

  it("shows a success status after a valid submit", async () => {
    const user = userEvent.setup();
    render(<ProfileForm />);
    await user.type(screen.getByRole("textbox", { name: "Name" }), "Asha");
    await user.type(screen.getByRole("textbox", { name: "Website" }), "https://asha.dev");
    await user.keyboard("{Enter}");
    await waitFor(() => {
      expect(release).toBeDefined();
    });
    release?.();
    expect(await screen.findByRole("status")).toHaveTextContent("Saved Asha.");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
