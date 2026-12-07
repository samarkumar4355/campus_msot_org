import { describe, expect, it } from "vitest";

import { ACADEMIC_COLUMNS, validateAcademicValues } from "./input";

describe("academic cell validation (SGPA only)", () => {
  it("keeps SGPA as the only academic column", () => {
    expect(ACADEMIC_COLUMNS.map((column) => column.key)).toEqual(["sgpa"]);
  });
  it("allows the 0 and 10 boundaries with up to 2 decimals", () => {
    expect(validateAcademicValues({ sgpa: "0" })).toEqual({});
    expect(validateAcademicValues({ sgpa: "10" })).toEqual({});
    expect(validateAcademicValues({ sgpa: "8.75" })).toEqual({});
  });
  it("rejects blanks, precision, out of range, negative and nonfinite values", () => {
    for (const sgpa of ["", "8.123", "10.01", "-1", "NaN"])
      expect(validateAcademicValues({ sgpa })).toHaveProperty("sgpa");
  });
});
