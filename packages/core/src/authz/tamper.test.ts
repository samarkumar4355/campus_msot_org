import { describe, expect, it } from "vitest";

import {
  assertNoForbiddenKeys,
  findForbiddenKeys,
  tamper,
  tamperBody,
  tamperFormData,
  tamperPath,
  tamperQuery,
  tamperRequest,
} from "./tamper";

describe("tamper() helpers and forbiddenKeys scanner", () => {
  it("rewrites campusId and studentId in path, query, body, and FormData without mutating originals", () => {
    expect(
      tamperPath("/admin/campuses/c-1/students/s-1", { campusId: "c-2", studentId: "s-2" }),
    ).toBe("/admin/campuses/c-2/students/s-2");
    expect(tamperQuery("/api/v1/students?page=2", { campusId: "c-2", studentId: "s-2" })).toBe(
      "/api/v1/students?page=2&campusId=c-2&studentId=s-2",
    );

    const original = { campusId: "c-1", studentId: "s-1", note: "ok" };
    const rewritten = tamperBody(original, { campusId: "c-2" });
    expect(original.campusId).toBe("c-1");
    expect(rewritten).toEqual({ campusId: "c-2", studentId: "s-1", note: "ok" });
    expect(tamper.campusId(original, "c-9").campusId).toBe("c-9");
    expect(tamper.studentId(original, "s-9").studentId).toBe("s-9");

    const fd = new FormData();
    fd.set("campusId", "c-1");
    const rewrittenFd = tamperFormData(fd, { campusId: "c-2", studentId: "s-2" });
    expect(fd.get("campusId")).toBe("c-1");
    expect(rewrittenFd.get("campusId")).toBe("c-2");
    expect(rewrittenFd.get("studentId")).toBe("s-2");
  });

  it("rewrites JSON request URL and body cleanly via tamperRequest()", async () => {
    const req = new Request("http://localhost:3000/api/v1/campuses/c-1/students/s-1?campusId=c-1", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ campusId: "c-1", studentId: "s-1", name: "Alice" }),
    });

    const tampered = await tamperRequest(req, { campusId: "c-2", studentId: "s-2" });
    const url = new URL(tampered.url);
    expect(url.pathname).toBe("/api/v1/campuses/c-2/students/s-2");
    expect(url.searchParams.get("campusId")).toBe("c-2");
    expect(url.searchParams.get("studentId")).toBe("s-2");
    expect(await tampered.json()).toEqual({ campusId: "c-2", studentId: "s-2", name: "Alice" });
  });

  it("detects nested forbidden keys and throws via assertNoForbiddenKeys()", () => {
    const payload = {
      items: [{ id: "1", publicName: "Alice", profile: { resumeUrl: "https://evil.test" } }],
    };
    expect(findForbiddenKeys(payload, ["phone", "resumeUrl"])).toEqual([
      "items[0].profile.resumeUrl",
    ]);
    expect(() =>
      assertNoForbiddenKeys(payload, ["phone", "resumeUrl"], "directory endpoint"),
    ).toThrow(/items\[0\]\.profile\.resumeUrl/);
    expect(() => assertNoForbiddenKeys(payload, ["phone"], "directory endpoint")).not.toThrow();
  });
});
