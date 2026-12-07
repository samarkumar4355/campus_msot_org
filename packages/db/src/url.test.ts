import { describe, expect, it } from "vitest";

import { resetLocalDatabase } from "./reset";
import {
  assertLocalDisposableDatabase,
  describeDatabaseUrl,
  parseDatabaseUrl,
  UnsafeDatabaseError,
} from "./url";

const SECRET = "s3cret-pw";
const url = (host: string, db: string, extra = "") =>
  `postgres://campus_owner:${SECRET}@${host}:5432/${db}${extra}`;

describe("assertLocalDisposableDatabase (db:reset:local guard)", () => {
  it.each([
    ["localhost", "campus_msot_dev"],
    ["127.0.0.1", "campus_msot_test"],
    ["db", "campus_msot_dev"],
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
  ])("rejects non-local host %s", (host) => {
    expect(() => assertLocalDisposableDatabase(url(host, "campus_msot_dev"))).toThrow(
      /is not local/,
    );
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
