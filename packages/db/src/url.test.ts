import { describe, expect, it, vi } from "vitest";

import { resetLocalDatabase } from "./reset";
import {
  allowedSupabaseProjects,
  assertLocalDisposableDatabase,
  describeDatabaseUrl,
  parseDatabaseUrl,
  supabaseProjectRef,
  UnsafeDatabaseError,
} from "./url";

const SECRET = "s3cret-pw";
const url = (host: string, db: string, extra = "") =>
  `postgres://campus_owner:${SECRET}@${host}:5432/${db}${extra}`;

describe("assertLocalDisposableDatabase (db:reset:local guard)", () => {
  it.each([
    ["localhost", "campus_msot_dev"],
    ["127.0.0.1", "campus_msot_test"],
    ["LOCALHOST", "x_test"],
  ])("accepts local host %s with disposable database %s", (host, db) => {
    expect(assertLocalDisposableDatabase(url(host, db)).database).toBe(db);
  });

  it.each([
    "prod.example.com",
    "10.0.0.5",
    "db.internal",
    "localhost.evil.example",
    "campus-db.cloud-provider.example",
    "[::1]",
    "db",
  ])("rejects non-local host %s", (host) => {
    expect(() =>
      assertLocalDisposableDatabase(url(host, "campus_msot_dev"), { allowedProjects: [] }),
    ).toThrow(/is not local/);
  });

  it.each([
    "campus_msot",
    "campus_msot_prod",
    "campus_msot_production",
    "campus_msot_dev_backup",
    "campus_msot_test2",
    "postgres",
    "dev",
    "Campus_MSOT_DEV",
  ])("rejects database name %s", (db) => {
    expect(() => assertLocalDisposableDatabase(url("localhost", db))).toThrow(/not disposable/);
  });

  it("test-only mode rejects a _dev database", () => {
    expect(() =>
      assertLocalDisposableDatabase(url("localhost", "campus_msot_dev"), { allowed: "test-only" }),
    ).toThrow(/must end in _test/);
  });

  it.each(["?host=prod.example.com", "?hostaddr=10.0.0.5", "?dbname=prod", "?port=6543"])(
    "rejects redirecting query parameter %s",
    (query) => {
      expect(() =>
        assertLocalDisposableDatabase(url("localhost", "campus_msot_dev", query)),
      ).toThrow(/query parameter/);
    },
  );

  it("allows harmless query parameters", () => {
    expect(() =>
      assertLocalDisposableDatabase(url("localhost", "campus_msot_dev", "?sslmode=disable")),
    ).not.toThrow();
  });

  it.each(["not a url", "mysql://u:p@localhost/x_dev", "http://localhost/x_dev"])(
    "rejects malformed or non-postgres URL %s",
    (raw) => {
      expect(() => assertLocalDisposableDatabase(raw)).toThrow(UnsafeDatabaseError);
    },
  );

  it("never includes the password in the error message", () => {
    try {
      assertLocalDisposableDatabase(url("prod.example.com", "campus_msot"));
      expect.unreachable();
    } catch (error) {
      expect((error as Error).message).not.toContain(SECRET);
    }
  });
});

describe("Supabase dev/test projects (DB_RESET_ALLOWED_PROJECTS)", () => {
  const DEV = "abcdefghij0123456789";
  const PROD = "zyxwvutsrq9876543210";
  const pooler = (ref: string, db: string) =>
    `postgres://campus_owner.${ref}:${SECRET}@aws-0-ap-south-1.pooler.supabase.com:5432/${db}`;
  const direct = (ref: string, db: string) =>
    `postgres://campus_owner:${SECRET}@db.${ref}.supabase.co:5432/${db}`;

  it("reads the project ref from a pooler user or a direct host", () => {
    expect(supabaseProjectRef(parseDatabaseUrl(pooler(DEV, "x_dev")))).toBe(DEV);
    expect(supabaseProjectRef(parseDatabaseUrl(direct(DEV, "x_dev")))).toBe(DEV);
    expect(supabaseProjectRef(parseDatabaseUrl(url("prod.example.com", "x_dev")))).toBeUndefined();
    expect(
      supabaseProjectRef(parseDatabaseUrl(url(`db.${DEV}.supabase.co.evil.example`, "x_dev"))),
    ).toBeUndefined();
  });

  it("parses the allowlist and ignores malformed refs", () => {
    expect(allowedSupabaseProjects(` ${DEV}, nope ,${PROD}`)).toEqual([DEV, PROD]);
    expect(allowedSupabaseProjects(undefined)).toEqual([]);
  });

  it.each([pooler, direct])("accepts an allowed project with a disposable database", (make) => {
    expect(
      assertLocalDisposableDatabase(make(DEV, "campus_msot_dev"), { allowedProjects: [DEV] })
        .database,
    ).toBe("campus_msot_dev");
  });

  it("rejects a project that is not listed", () => {
    expect(() =>
      assertLocalDisposableDatabase(pooler(PROD, "campus_msot_dev"), { allowedProjects: [DEV] }),
    ).toThrow(/DB_RESET_ALLOWED_PROJECTS/);
  });

  it("ignores DB_RESET_ALLOWED_PROJECTS when NODE_ENV is production", () => {
    vi.stubEnv("DB_RESET_ALLOWED_PROJECTS", DEV);
    try {
      expect(assertLocalDisposableDatabase(pooler(DEV, "campus_msot_dev")).database).toBe(
        "campus_msot_dev",
      );
      vi.stubEnv("NODE_ENV", "production");
      expect(() => assertLocalDisposableDatabase(pooler(DEV, "campus_msot_dev"))).toThrow(
        /DB_RESET_ALLOWED_PROJECTS/,
      );
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("still requires a disposable database name on an allowed project", () => {
    expect(() =>
      assertLocalDisposableDatabase(pooler(DEV, "postgres"), { allowedProjects: [DEV] }),
    ).toThrow(/not disposable/);
  });
});

describe("resetLocalDatabase refuses before connecting", () => {
  it("rejects a remote host", async () => {
    await expect(resetLocalDatabase(url("prod.example.com", "campus_msot_dev"))).rejects.toThrow(
      UnsafeDatabaseError,
    );
  });

  it("rejects a wrong database name", async () => {
    await expect(resetLocalDatabase(url("localhost", "campus_msot"))).rejects.toThrow(
      /not disposable/,
    );
  });

  it("rejects when NODE_ENV is production, even for a local _dev database", async () => {
    await expect(
      resetLocalDatabase(url("localhost", "campus_msot_dev"), "production"),
    ).rejects.toThrow(/NODE_ENV is production/);
  });
});

describe("describeDatabaseUrl / parseDatabaseUrl", () => {
  it("prints user, host, port and database, never the password", () => {
    const described = describeDatabaseUrl(url("localhost", "campus_msot_dev"));
    expect(described).toBe("campus_owner@localhost:5432/campus_msot_dev");
    expect(described).not.toContain(SECRET);
  });

  it("defaults the port to 5432", () => {
    expect(parseDatabaseUrl("postgresql://u@localhost/x_dev").port).toBe("5432");
  });
});
