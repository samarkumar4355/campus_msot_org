import type { WorkContent, WorkStatus } from "@campus-msot/core/work";

export type WorkKind = WorkContent["kind"];
export const WORK_KINDS: Readonly<Record<WorkKind, string>> = {
  project: "Project",
  achievement: "Achievement",
  certificate: "Certificate",
  hackathon: "Hackathon",
  oss_evidence: "Open source contribution",
  oss_program: "Open source program",
};
export const WORK_STATUSES: Readonly<Record<WorkStatus, string>> = {
  draft: "Draft",
  pending: "In review",
  rejected: "Needs fixing",
  verified: "Verified",
  correction_pending: "Correction in review",
};
export function isWorkKind(value: string | undefined): value is WorkKind {
  return value !== undefined && Object.hasOwn(WORK_KINDS, value);
}
export interface WorkField {
  readonly name: string;
  readonly label: string;
  readonly type?: "textarea" | "url" | "date" | "number" | "checkbox" | "tags" | "team" | "project";
  readonly optional?: boolean;
  readonly maxLength?: number;
  readonly options?: readonly string[];
  readonly hint?: string;
}
export const WORK_FIELDS: Readonly<Record<WorkKind, readonly WorkField[]>> = {
  project: [
    { name: "shortDesc", label: "Short description", maxLength: 160 },
    { name: "longDesc", label: "Full description", type: "textarea", maxLength: 4000 },
    {
      name: "category",
      label: "Category",
      options: ["personal", "group", "academic", "client", "startup", "other"],
    },
    { name: "role", label: "Your role" },
    {
      name: "techTags",
      label: "Tech tags",
      type: "tags",
      optional: true,
      hint: "Separate with commas. Up to 15 tags.",
    },
    {
      name: "liveUrl",
      label: "Live URL",
      type: "url",
      hint: "Required https:// link to the working project.",
    },
    { name: "repoUrl", label: "Repository URL", type: "url", optional: true },
    { name: "demoVideoUrl", label: "Demo video URL", type: "url", optional: true },
    {
      name: "hasRealUsers",
      label: "This project has real users",
      type: "checkbox",
      optional: true,
    },
    {
      name: "realUsersEvidence",
      label: "Evidence of real users",
      type: "textarea",
      optional: true,
    },
    {
      name: "team",
      label: "Team members",
      type: "team",
      optional: true,
      hint: "One person per line: name | role. Leave blank for a solo project.",
    },
    { name: "startedOn", label: "Started on", type: "date", optional: true },
    { name: "completedOn", label: "Completed on", type: "date", optional: true },
  ],
  achievement: [
    { name: "description", label: "Description", type: "textarea" },
    { name: "issuer", label: "Issuer" },
    { name: "eventName", label: "Event name" },
    { name: "achievedOn", label: "Achieved on", type: "date" },
    { name: "resultRank", label: "Result or rank" },
    { name: "category", label: "Category" },
    { name: "proofUrl", label: "Proof URL", type: "url" },
    { name: "relatedUrl", label: "Related URL", type: "url", optional: true },
  ],
  certificate: [
    { name: "issuer", label: "Issuer" },
    { name: "area", label: "Area" },
    { name: "grade", label: "Grade", optional: true },
    { name: "issuedOn", label: "Issued on", type: "date" },
    { name: "credentialId", label: "Credential ID", optional: true },
    { name: "verificationUrl", label: "Verification URL", type: "url" },
  ],
  hackathon: [
    { name: "eventName", label: "Event name" },
    { name: "organiser", label: "Organiser" },
    { name: "level", label: "Level", options: ["college", "state", "national", "international"] },
    { name: "result", label: "Result", options: ["participant", "finalist", "winner"] },
    { name: "eventDate", label: "Event date", type: "date" },
    { name: "proofUrl", label: "Proof URL", type: "url" },
    { name: "projectWorkItemId", label: "Related project", type: "project", optional: true },
  ],
  oss_evidence: [
    { name: "prUrl", label: "Pull request URL", type: "url" },
    { name: "forge", label: "Forge", options: ["github", "gitlab", "other"] },
  ],
  oss_program: [
    {
      name: "program",
      label: "Program",
      options: ["gsoc", "lfx", "outreachy", "mlh_fellowship", "other"],
    },
    { name: "year", label: "Year", type: "number" },
    { name: "org", label: "Organisation" },
    { name: "proofUrl", label: "Proof URL", type: "url" },
  ],
};
export function workFormValues(content: WorkContent): Record<string, string> {
  return Object.fromEntries(
    Object.entries({ title: content.title, ...content.details }).map(([key, value]) => [
      key,
      Array.isArray(value)
        ? value
            .map((v: string | { name: string; role: string }) =>
              typeof v === "string" ? v : `${v.name} | ${v.role}`,
            )
            .join(key === "team" ? "\n" : ", ")
        : value == null
          ? ""
          : String(value),
    ]),
  );
}
