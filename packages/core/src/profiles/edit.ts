import { z } from "zod";

import { normalizeProfileLink } from "./normalize";

const optionalText = (max: number) => z.string().trim().max(max).nullish();
const requiredLink = z.string().trim().min(1, "This link is required.").max(2048);
const list = z
  .union([z.string().max(5000), z.array(z.string().max(80)).max(50)])
  .transform((value) => [
    ...new Set(
      (typeof value === "string" ? value.split(/[,\n]/) : value)
        .map((item) => item.trim())
        .filter(Boolean),
    ),
  ])
  .pipe(z.array(z.string().max(80)).max(50));
const otherLink = z.strictObject({
  label: z.string().trim().min(1).max(80),
  url: z.string().max(2048),
});
const otherLinks = z
  .union([z.string().max(12000), z.array(otherLink).max(5)])
  .transform((value, ctx) => {
    const links =
      typeof value === "string"
        ? value
            .split("\n")
            .filter((line) => line.trim())
            .map((line) => {
              const separator = line.indexOf("|");
              return {
                label: separator < 0 ? "" : line.slice(0, separator).trim(),
                url: separator < 0 ? line.trim() : line.slice(separator + 1).trim(),
              };
            })
        : value;
    if (links.length > 5) ctx.addIssue({ code: "custom", message: "Add at most 5 other links." });
    return links.map((link) => {
      const result = normalizeProfileLink(link.url);
      if (!link.label || link.label.length > 80 || !result.ok)
        ctx.addIssue({
          code: "custom",
          message: result.ok ? "Give each link a label of 1–80 characters." : result.error.message,
        });
      return { label: link.label, url: result.ok ? result.value.url : link.url };
    });
  });

export const editProfileSchema = z.strictObject({
  github: requiredLink,
  linkedin: requiredLink,
  resumeUrl: requiredLink,
  leetcode: requiredLink,
  codeforces: optionalText(300),
  codechef: optionalText(300),
  gfg: optionalText(300),
  hackerrank: optionalText(300),
  bio: optionalText(600),
  skills: z.union([z.string().max(5000), z.array(z.string().max(40)).max(30)]).nullish(),
  interests: list.default([]),
  track: optionalText(80),
  phone: optionalText(32),
  portfolioUrl: optionalText(2048),
  otherLinks: otherLinks.default([]),
  shareResumeWithMembers: z
    .union([z.boolean(), z.literal("on"), z.literal("true"), z.literal("false")])
    .optional()
    .transform((value) => value === true || value === "on" || value === "true"),
  fieldVisibility: z
    .array(
      z.strictObject({
        fieldKey: z.string().max(100),
        audience: z.enum(["members", "campus_admin", "super_admin"]),
      }),
    )
    .max(64)
    .default([]),
});

export type EditProfileInput = z.input<typeof editProfileSchema>;
