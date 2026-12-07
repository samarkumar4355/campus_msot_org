import { describe, expect, it } from "vitest";

import {
  constantTimeEqualNormalized,
  extractEmailDomain,
  matchesAllowedEmailDomain,
  normalizeEmail,
  normalizeRollNo,
} from "./activation";

describe("student activation email & domain helpers", () => {
  it("normalizes email by trimming whitespace and lowercasing", () => {
    expect(normalizeEmail("  Asha.Verma@STUDENTS.MIRAI.TEST \n")).toBe(
      "asha.verma@students.mirai.test",
    );
  });

  it("extracts the domain from normalized email addresses", () => {
    expect(extractEmailDomain("asha@students.mirai.test")).toBe("students.mirai.test");
    expect(extractEmailDomain("invalid")).toBe("");
    expect(extractEmailDomain("trailing@")).toBe("");
  });

  it("matches exact domains case-insensitively and rejects subdomains unless *.domain", () => {
    expect(matchesAllowedEmailDomain("students.mirai.test", "students.mirai.test")).toBe(true);
    expect(matchesAllowedEmailDomain("STUDENTS.MIRAI.TEST", "students.mirai.test")).toBe(true);
    expect(matchesAllowedEmailDomain("cs.students.mirai.test", "students.mirai.test")).toBe(false);
    expect(matchesAllowedEmailDomain("evil-students.mirai.test", "students.mirai.test")).toBe(
      false,
    );
  });

  it("matches subdomains only when allowlist pattern starts with *.", () => {
    expect(matchesAllowedEmailDomain("cs.mirai.test", "*.mirai.test")).toBe(true);
    expect(matchesAllowedEmailDomain("a.b.mirai.test", "*.mirai.test")).toBe(true);
    expect(matchesAllowedEmailDomain("mirai.test", "*.mirai.test")).toBe(false);
    expect(matchesAllowedEmailDomain("evilmirai.test", "*.mirai.test")).toBe(false);
    expect(matchesAllowedEmailDomain("cs.mirai.test", "*.*.mirai.test")).toBe(false);
  });

  it("normalizes roll numbers and compares them in constant time", () => {
    expect(normalizeRollNo("  demo-001 \t")).toBe("DEMO-001");
    expect(constantTimeEqualNormalized("DEMO-001", "DEMO-001")).toBe(true);
    expect(constantTimeEqualNormalized("DEMO-001", "DEMO-002")).toBe(false);
    expect(constantTimeEqualNormalized("DEMO-001", "DEMO-0010")).toBe(false);
  });
});
