import { describe, expect, it } from "vitest";

import { cn } from "./cn";

describe("cn", () => {
  it("joins conditional class names", () => {
    expect(cn("a", false, null, undefined, { b: true, c: false }, ["d"])).toBe("a b d");
  });

  it("lets later utilities override conflicting earlier ones", () => {
    expect(cn("px-2 py-1", "px-4")).toBe("py-1 px-4");
    expect(cn("bg-primary-solid text-on-primary", "bg-danger-solid")).toBe(
      "text-on-primary bg-danger-solid",
    );
  });

  it("keeps project colour tokens apart from font sizes", () => {
    expect(cn("text-sm text-success-fg")).toBe("text-sm text-success-fg");
    expect(cn("text-sm", "text-xl")).toBe("text-xl");
  });
});
