import { describe, expect, it } from "vitest";

import { databaseReady } from "./health";

describe("database readiness", () => {
  it("requires a successful query", async () => {
    expect(await databaseReady(() => Promise.resolve({ rows: [{ one: 1 }] }))).toBe(true);
    expect(await databaseReady(() => Promise.reject(new Error("private connection details")))).toBe(
      false,
    );
  });
  it("bounds a stalled query without returning its error", async () => {
    expect(await databaseReady(() => new Promise<never>(() => undefined), 10)).toBe(false);
  });
});
