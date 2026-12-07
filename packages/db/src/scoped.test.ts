import { describe, expect, it } from "vitest";

import {
  assertCampusScope,
  countCampusStudents,
  getCampusStudent,
  listCampusBatches,
  listCampusSections,
  listCampusStudents,
  MissingCampusScopeError,
} from "./scoped";

import type { Executor } from "./client";

const ID = "0190f1e2-7a3b-7c4d-8e5f-0123456789ab";

/** A database stand-in that fails the test if any query is attempted. */
const untouchable = new Proxy({} as Executor, {
  get() {
    throw new Error("the database must not be touched without a campus scope");
  },
});

describe("assertCampusScope", () => {
  it.each([["all"], [[ID]], [[ID, ID.replace(/b$/, "c")]]])("accepts %j", (value) => {
    expect(() => assertCampusScope(value)).not.toThrow();
  });

  it.each([
    ["undefined", undefined],
    ["null", null],
    ["empty list", []],
    ["empty string id", [""]],
    ["non-uuid id", ["ghaziabad"]],
    ["number id", [42]],
    ['"ALL" (wrong case)', "ALL"],
    ["a bare string id", ID],
    ["an object", { campusIds: [ID] }],
  ])("rejects %s", (_label, value) => {
    expect(() => assertCampusScope(value)).toThrow(MissingCampusScopeError);
  });
});

describe("scoped helpers refuse to run without campusIds", () => {
  const calls: Array<[string, () => unknown]> = [
    ["listCampusStudents({})", () => listCampusStudents(untouchable, {} as never)],
    ["listCampusStudents(undefined)", () => listCampusStudents(untouchable, undefined as never)],
    ["listCampusStudents([] )", () => listCampusStudents(untouchable, { campusIds: [] as never })],
    ["countCampusStudents({})", () => countCampusStudents(untouchable, {} as never)],
    ["getCampusStudent({ id })", () => getCampusStudent(untouchable, { id: ID } as never)],
    ["listCampusBatches({})", () => listCampusBatches(untouchable, {} as never)],
    ["listCampusSections({})", () => listCampusSections(untouchable, {} as never)],
  ];

  it.each(calls)("%s throws MissingCampusScopeError before any query", async (_label, call) => {
    await expect(Promise.resolve().then(call)).rejects.toBeInstanceOf(MissingCampusScopeError);
  });

  it("rejects an out-of-range page size", async () => {
    await expect(
      Promise.resolve().then(() =>
        listCampusStudents(untouchable, { campusIds: [ID], limit: 10_000 }),
      ),
    ).rejects.toBeInstanceOf(RangeError);
  });
});
