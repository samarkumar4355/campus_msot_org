import { describe, expect, it } from "vitest";
import { z } from "zod";

import { MAX_PAGE_SIZE, defineList, listOffset } from "./index";

const students = defineList({
  sortKeys: ["name", "rollNumber", "createdAt"],
  defaultSort: { key: "name", dir: "asc" },
  filters: {
    q: z.string().trim().max(100),
    campus: z.uuid(),
    status: z.array(z.enum(["active", "invited", "inactive"])),
    verified: z.stringbool(),
    minYear: z.coerce.number().int().min(1).max(5),
  },
});

const CAMPUS = "0193a0e4-7c1a-7e00-8000-000000000001";

describe("defineList", () => {
  it("has clean defaults that serialise to an empty query string", () => {
    expect(students.defaults()).toEqual({
      page: 1,
      pageSize: 25,
      sort: { key: "name", dir: "asc" },
      filters: {},
    });
    expect(students.toSearchParams(students.defaults()).toString()).toBe("");
    expect(students.fromSearchParams(new URLSearchParams())).toEqual(students.defaults());
  });

  it("rejects bad definitions", () => {
    expect(() =>
      defineList({
        sortKeys: ["a"],
        defaultSort: { key: "a", dir: "asc" },
        filters: { page: z.string() },
      }),
    ).toThrow(/reserved/);
    expect(() =>
      // @ts-expect-error -- "b" is not a sort key
      defineList({ sortKeys: ["a"], defaultSort: { key: "b", dir: "asc" }, filters: {} }),
    ).toThrow(/not one of sortKeys/);
    expect(() =>
      defineList({
        sortKeys: ["a"],
        defaultSort: { key: "a", dir: "asc" },
        filters: {},
        defaultPageSize: 101,
      }),
    ).toThrow(/defaultPageSize/);
  });
});

describe("ListQuery ↔ URL search params round-trip", () => {
  const cases: ReturnType<typeof students.defaults>[] = [
    students.defaults(),
    { page: 3, pageSize: 50, sort: { key: "rollNumber", dir: "desc" }, filters: {} },
    {
      page: 2,
      pageSize: 100,
      sort: { key: "createdAt", dir: "asc" },
      filters: {
        q: "asha k",
        campus: CAMPUS,
        status: ["active", "invited"],
        verified: false,
        minYear: 2,
      },
    },
    {
      page: 1,
      pageSize: 10,
      sort: { key: "name", dir: "desc" },
      filters: { verified: true, status: ["inactive"] },
    },
    { page: 1, pageSize: 25, sort: { key: "name", dir: "asc" }, filters: { q: "a&b=c?d #e/ü" } },
  ];

  it.each(cases.map((q, i) => [i, q] as const))(
    "case %i survives toSearchParams → fromSearchParams",
    (_i, query) => {
      const params = students.toSearchParams(query);
      // Through a real URL string, as the browser would do it.
      const reparsed = students.fromSearchParams(new URLSearchParams(`?${params.toString()}`));
      expect(reparsed).toEqual(query);
      const strict = students.parseStrict(params);
      expect(strict.success && strict.data).toEqual(query);
    },
  );

  it("writes the documented URL format and omits defaults", () => {
    const params = students.toSearchParams(cases[2]!);
    expect(params.toString()).toBe(
      `page=2&pageSize=100&sort=createdAt&q=asha+k&campus=${CAMPUS}&status=active&status=invited&verified=false&minYear=2`,
    );
  });

  it("accepts a Next.js searchParams record", () => {
    expect(
      students.fromSearchParams({
        page: "4",
        status: ["active", "inactive"],
        sort: "rollNumber",
        dir: undefined,
      }),
    ).toEqual({
      page: 4,
      pageSize: 25,
      sort: { key: "rollNumber", dir: "asc" },
      filters: { status: ["active", "inactive"] },
    });
  });
});

describe("fromSearchParams is lenient with user-edited URLs", () => {
  it("drops invalid values, clamps pageSize and ignores unknown keys", () => {
    const query = students.fromSearchParams(
      new URLSearchParams(
        "page=0&pageSize=5000&sort=password&dir=sideways&campus=not-a-uuid&status=active&status=hacked&status=active&verified=maybe&minYear=9&evil=1",
      ),
    );
    expect(query).toEqual({
      page: 1,
      pageSize: MAX_PAGE_SIZE,
      sort: { key: "name", dir: "asc" },
      filters: { status: ["active"] },
    });
  });

  it.each(["-1", "1.5", "abc", "1e3", "99999999999999999999", ""])(
    "page=%j falls back to 1",
    (page) => {
      expect(students.fromSearchParams(new URLSearchParams({ page })).page).toBe(1);
    },
  );
});

describe("strict parsing", () => {
  it.each([
    "pageSize=101",
    "page=0",
    "page=abc",
    "sort=password",
    "dir=sideways",
    "evil=1",
    "campus=not-a-uuid",
    "status=active&status=hacked",
    "verified=maybe",
  ])("rejects %j", (qs) => {
    expect(students.parseStrict(new URLSearchParams(qs)).success).toBe(false);
  });

  it("accepts valid input and applies defaults", () => {
    const result = students.parseStrict({ status: ["active"], pageSize: "100" });
    expect(result.success && result.data).toEqual({
      page: 1,
      pageSize: 100,
      sort: { key: "name", dir: "asc" },
      filters: { status: ["active"] },
    });
  });
});

describe("update and listOffset", () => {
  it("resets to page 1 on any change except page", () => {
    const q = { ...students.defaults(), page: 4 };
    expect(students.update(q, { page: 5 }).page).toBe(5);
    expect(students.update(q, { sort: { key: "rollNumber", dir: "asc" } }).page).toBe(1);
    expect(students.update(q, { filters: { q: "x" } }).page).toBe(1);
    expect(students.update(q, { pageSize: 50 })).toMatchObject({ page: 1, pageSize: 50 });
  });

  it("computes SQL offsets", () => {
    expect(listOffset({ page: 1, pageSize: 25 })).toBe(0);
    expect(listOffset({ page: 3, pageSize: 50 })).toBe(100);
  });
});
