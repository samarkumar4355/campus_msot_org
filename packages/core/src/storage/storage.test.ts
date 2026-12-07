import { describe, expect, it } from "vitest";

import { loadServerEnv } from "@campus-msot/config/env";

import { StorageConfigError, storageClient } from "./index";

describe("storageClient", () => {
  it("names the missing variables and never echoes the key", () => {
    const env = loadServerEnv({ NODE_ENV: "test", SUPABASE_SERVICE_ROLE_KEY: "secret-key-123" });
    expect(() => storageClient(env)).toThrow(StorageConfigError);
    expect(() => storageClient(env)).toThrow(/SUPABASE_URL/);
    expect(() => storageClient(env)).not.toThrow(/secret-key-123|SUPABASE_SERVICE_ROLE_KEY/);
  });

  it("requires both variables", () => {
    const env = loadServerEnv({ NODE_ENV: "test" });
    expect(() => storageClient(env)).toThrow(/SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY/);
  });
});
