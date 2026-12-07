import { z } from "zod";

import { safeHttpsUrlSchema } from "../validation/url";

const text = z.string().trim().min(1);
const optionalText = text.nullish();
const link = safeHttpsUrlSchema;
const optionalLink = link.nullish();
const day = z.iso.date();
const projectDetails = z
  .strictObject({
    shortDesc: text.max(160),
    longDesc: text.max(4000),
    category: z.enum(["personal", "group", "academic", "client", "startup", "other"]),
    role: text,
    techTags: z.array(text).max(15),
    liveUrl: link,
    repoUrl: optionalLink,
    demoVideoUrl: optionalLink,
    hasRealUsers: z.boolean(),
    realUsersEvidence: optionalText,
    team: z.array(z.strictObject({ name: text, role: text })),
    startedOn: day.nullish(),
    completedOn: day.nullish(),
  })
  .refine((data) => !data.startedOn || !data.completedOn || data.completedOn >= data.startedOn, {
    message: "Completion cannot precede the start date.",
    path: ["completedOn"],
  });
export const workContentSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("project"), title: text, details: projectDetails }),
  z.strictObject({
    kind: z.literal("achievement"),
    title: text,
    details: z.strictObject({
      description: text,
      issuer: text,
      eventName: text,
      achievedOn: day,
      resultRank: text,
      category: text,
      proofUrl: link,
      relatedUrl: optionalLink,
    }),
  }),
  z.strictObject({
    kind: z.literal("certificate"),
    title: text,
    details: z.strictObject({
      issuer: text,
      area: text,
      grade: optionalText,
      issuedOn: day,
      credentialId: optionalText,
      verificationUrl: link,
    }),
  }),
  z.strictObject({
    kind: z.literal("hackathon"),
    title: text,
    details: z.strictObject({
      eventName: text,
      organiser: text,
      level: z.enum(["college", "state", "national", "international"]),
      result: z.enum(["participant", "finalist", "winner"]),
      eventDate: day,
      proofUrl: link,
      projectWorkItemId: z.uuid().nullish(),
    }),
  }),
  z.strictObject({
    kind: z.literal("oss_evidence"),
    title: text,
    details: z.strictObject({
      prUrl: link,
      forge: z.enum(["github", "gitlab", "other"]),
      ghPullRequestId: z.uuid().nullish(),
    }),
  }),
  z.strictObject({
    kind: z.literal("oss_program"),
    title: text,
    details: z.strictObject({
      program: z.enum(["gsoc", "lfx", "outreachy", "mlh_fellowship", "other"]),
      year: z.number().int(),
      org: text,
      proofUrl: link,
    }),
  }),
]);
export type WorkContent = z.output<typeof workContentSchema>;
export const workTargetSchema = z.strictObject({
  id: z.uuid(),
  version: z.number().int().positive(),
});
export const editWorkSchema = workTargetSchema.extend({ content: workContentSchema });
export const reviewWorkSchema = workTargetSchema
  .extend({
    decision: z.enum(["verified", "rejected"]),
    studentReason: optionalText,
    privateNote: optionalText,
    mentorRating: z.number().int().min(1).max(5).nullish(),
    liveLinkOk: z.boolean().nullish(),
    realUsersConfirmed: z.boolean().nullish(),
    certificateChecked: z.boolean().nullish(),
    level: z.enum(["college", "state", "national", "international"]).optional(),
    result: z.enum(["participant", "finalist", "winner"]).optional(),
  })
  .refine((input) => input.decision !== "rejected" || Boolean(input.studentReason), {
    message: "A rejection reason is required.",
    path: ["studentReason"],
  });
export type WorkTarget = z.output<typeof workTargetSchema>;
export type WorkReviewInput = z.output<typeof reviewWorkSchema>;
