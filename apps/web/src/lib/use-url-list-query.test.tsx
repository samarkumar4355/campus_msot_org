import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { defineList } from "@campus-msot/core/list";

import { useUrlListQuery } from "./use-url-list-query";

const nav = vi.hoisted(() => ({
  replace: vi.fn(),
  search: "",
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: nav.replace }),
  usePathname: () => "/admin/students",
  useSearchParams: () => new URLSearchParams(nav.search),
}));

const list = defineList({
  sortKeys: ["name", "roll"],
  defaultSort: { key: "name", dir: "asc" },
  filters: { status: z.array(z.enum(["active", "invited"])) },
});

beforeEach(() => {
  nav.replace.mockReset();
  nav.search = "";
});

describe("useUrlListQuery", () => {
  it("reads the query from the URL leniently", () => {
    nav.search = "page=3&sort=roll&dir=desc&status=active&status=bogus&pageSize=999";
    const { result } = renderHook(() => useUrlListQuery(list));
    expect(result.current[0]).toEqual({
      page: 3,
      pageSize: 100,
      sort: { key: "roll", dir: "desc" },
      filters: { status: ["active"] },
    });
  });

  it("writes changes with router.replace without scrolling, omitting defaults", () => {
    const { result } = renderHook(() => useUrlListQuery(list));
    act(() => {
      result.current[1](list.update(result.current[0], { filters: { status: ["invited"] } }));
    });
    expect(nav.replace).toHaveBeenLastCalledWith("/admin/students?status=invited", {
      scroll: false,
    });
    act(() => {
      result.current[1](list.defaults());
    });
    expect(nav.replace).toHaveBeenLastCalledWith("/admin/students", { scroll: false });
  });
});
