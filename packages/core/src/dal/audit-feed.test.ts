import { describe, expect, it } from "vitest";

import { projectAuditDiff } from "./audit-feed";

describe("audit projection", () => {
  it.each(["campus_admin_staff", "campus_admin_student"] as const)(
    "redacts academic actions, mixed private values and unknown payloads for %s",
    (audience) => {
      expect(
        projectAuditDiff(
          "academic_cell",
          "academic.update",
          { value: "8.77" },
          { value: "9.11" },
          audience,
        ),
      ).toEqual({ before: null, after: null, redacted: true });
      const result = projectAuditDiff(
        "student",
        "student.update",
        { fullName: "Old", phone: "private", officialEmail: "private@mirai.test", cgpa: 8 },
        {
          fullName: { before: "Old", after: "New" },
          status: "active",
          privateNote: "hidden",
          password: "hidden",
          phone: "hidden",
        },
        audience,
      );
      expect(result.before).toEqual({ fullName: "Old" });
      expect(result.after).toEqual({ fullName: { before: "Old", after: "New" }, status: "active" });
      expect(
        projectAuditDiff("unknown", "content.update", null, { payload: "hidden" }, audience).after,
      ).toBeNull();
      expect(
        projectAuditDiff(
          "student",
          "student.update",
          null,
          { fullName: { cgpa: 9, privateNote: "hidden" } },
          audience,
        ).after,
      ).toBeNull();
    },
  );
  it("honors field narrowing and preserves HQ academic diffs while scrubbing credentials", () => {
    expect(
      projectAuditDiff(
        "student",
        "student.update",
        null,
        { fullName: "hidden", status: "active" },
        "campus_admin_staff",
        { hqAudiences: { "student.fullName": "super_admin" } },
      ).after,
    ).toEqual({ status: "active" });
    expect(
      projectAuditDiff(
        "academic_cell",
        "academic.update",
        { value: 8 },
        { value: 9, token: "hidden" },
        "super_admin",
      ).after,
    ).toEqual({ value: 9, token: "[REDACTED]" });
  });
});
