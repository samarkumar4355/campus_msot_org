import { describe, expect, it } from "vitest";
import { z } from "zod";

import {
  fieldError,
  fieldErrorsFromZod,
  formDataToObject,
  initialFormState,
  parseForm,
  submittedValue,
} from "./form-state";

function fd(entries: [string, string | Blob][]): FormData {
  const data = new FormData();
  for (const [k, v] of entries) data.append(k, v);
  return data;
}

const schema = z
  .object({
    email: z.email("Enter a valid email address."),
    password: z.string().min(12, "Use at least 12 characters."),
    tags: z.array(z.string()).optional(),
  })
  .refine((v) => v.email !== "blocked@students.mirai.test", {
    message: "This account is blocked.",
  });

describe("formDataToObject", () => {
  it("keeps single values as strings, repeated keys as arrays and drops files", () => {
    const data = fd([
      ["a", "1"],
      ["tags", "x"],
      ["tags", "y"],
      ["upload", new Blob(["x"])],
    ]);
    expect(formDataToObject(data)).toEqual({ a: "1", tags: ["x", "y"] });
  });
});

describe("parseForm", () => {
  it("returns typed data on success", () => {
    const result = parseForm(
      schema,
      fd([
        ["email", "a@students.mirai.test"],
        ["password", "correct horse battery"],
      ]),
    );
    expect(result).toEqual({
      ok: true,
      data: { email: "a@students.mirai.test", password: "correct horse battery" },
    });
  });

  it("maps Zod issues to field errors and echoes values except secrets", () => {
    const result = parseForm(
      schema,
      fd([
        ["email", "nope"],
        ["password", "short"],
      ]),
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.state).toEqual({
      status: "error",
      message: "Please correct the highlighted fields.",
      fieldErrors: {
        email: ["Enter a valid email address."],
        password: ["Use at least 12 characters."],
      },
      values: { email: "nope" },
    });
    expect(fieldError(result.state, "email")).toEqual(["Enter a valid email address."]);
    expect(submittedValue(result.state, "email")).toBe("nope");
    expect(submittedValue(result.state, "password")).toBeUndefined();
  });

  it("puts form-level issues under _form and honours extra redactions", () => {
    const result = parseForm(
      schema,
      fd([
        ["email", "blocked@students.mirai.test"],
        ["password", "long enough password"],
      ]),
      { redact: ["email"], message: "Could not sign in." },
    );
    if (result.ok) throw new Error("expected failure");
    expect(result.state).toMatchObject({
      message: "Could not sign in.",
      fieldErrors: { _form: ["This account is blocked."] },
      values: {},
    });
  });

  it("field helpers return nothing for idle state", () => {
    expect(fieldError(initialFormState, "email")).toBeUndefined();
    expect(submittedValue(initialFormState, "email")).toBeUndefined();
    expect(fieldErrorsFromZod(new z.ZodError([]))).toEqual({});
  });
});
