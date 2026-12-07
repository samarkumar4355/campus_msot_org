import { describe, expect, it } from "vitest";

import { decodeWorkForm } from "./work-form";

function projectForm(extra: Record<string, string> = {}) {
  const data = new FormData();
  for (const [key, value] of Object.entries({
    intent: "create_submit",
    kind: "project",
    title: "DEMO project",
    shortDesc: "Short",
    longDesc: "Long",
    category: "personal",
    role: "Developer",
    liveUrl: "https://example.test/?utm_source=demo",
    ...extra,
  }))
    data.set(key, value);
  return data;
}
describe("My Work server form decoding", () => {
  it("requires a live HTTPS URL and accepts no repository URL", () => {
    expect(() => decodeWorkForm(projectForm({ liveUrl: "" }))).toThrow();
    expect(() => decodeWorkForm(projectForm({ liveUrl: "http://example.test" }))).toThrow();
    const content = decodeWorkForm(projectForm()).content;
    expect(content?.kind).toBe("project");
    if (content?.kind !== "project") throw new Error("Wrong kind");
    expect(content.details.repoUrl).toBeNull();
    expect(content.details.liveUrl).toBe("https://example.test/");
  });
  it("enforces tag and description limits and parses teams and booleans", () => {
    expect(() =>
      decodeWorkForm(
        projectForm({ techTags: Array.from({ length: 16 }, (_, i) => `tag${i}`).join(",") }),
      ),
    ).toThrow();
    expect(() => decodeWorkForm(projectForm({ shortDesc: "a".repeat(161) }))).toThrow();
    expect(() => decodeWorkForm(projectForm({ longDesc: "a".repeat(4001) }))).toThrow();
    expect(() => decodeWorkForm(projectForm({ team: "Missing separator" }))).toThrow();
    const content = decodeWorkForm(
      projectForm({ team: "DEMO Alice | Developer", hasRealUsers: "true" }),
    ).content;
    if (content?.kind !== "project") throw new Error("Wrong kind");
    expect(content.details.team).toEqual([{ name: "DEMO Alice", role: "Developer" }]);
    expect(content.details.hasRealUsers).toBe(true);
  });
  it("rejects uploads, duplicate fields and server-owned fields", () => {
    const upload = projectForm();
    upload.append("proof", new Blob(["DEMO"]), "proof.txt");
    expect(() => decodeWorkForm(upload)).toThrow(/File uploads/);
    const duplicate = projectForm();
    duplicate.append("title", "other");
    expect(() => decodeWorkForm(duplicate)).toThrow(/one text value/);
    for (const field of ["campusId", "studentId", "status", "mentorRating", "privateNote"])
      expect(() => decodeWorkForm(projectForm({ [field]: "tamper" }))).toThrow(
        /Unexpected form field/,
      );
    expect(() => decodeWorkForm(projectForm({ repoUrl: "javascript:alert(1)" }))).toThrow();
  });
});
