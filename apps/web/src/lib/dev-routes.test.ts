import { describe, expect, it } from "vitest";

import { devRoutesEnabled } from "./dev-routes";

describe("devRoutesEnabled", () => {
  it("is on only outside production with ENABLE_DEV_ROUTES=true", () => {
    expect(devRoutesEnabled({ NODE_ENV: "development", ENABLE_DEV_ROUTES: "true" })).toBe(true);
    expect(devRoutesEnabled({ NODE_ENV: "test", ENABLE_DEV_ROUTES: "true" })).toBe(true);
  });

  it("is off by default, when false, and always in production", () => {
    expect(devRoutesEnabled({ NODE_ENV: "development" })).toBe(false);
    expect(devRoutesEnabled({ NODE_ENV: "development", ENABLE_DEV_ROUTES: "false" })).toBe(false);
    expect(devRoutesEnabled({ NODE_ENV: "production", ENABLE_DEV_ROUTES: "true" })).toBe(false);
    expect(devRoutesEnabled({ NODE_ENV: "production" })).toBe(false);
  });

  it("treats invalid configuration as disabled", () => {
    expect(devRoutesEnabled({ NODE_ENV: "development", ENABLE_DEV_ROUTES: "yes please" })).toBe(
      false,
    );
  });
});
