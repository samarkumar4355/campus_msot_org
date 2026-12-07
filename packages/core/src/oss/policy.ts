import { z } from "zod";

import type { OssPolicyRules, PrDisqualifyReason } from "@campus-msot/db";

export const ossPolicySchema = z.strictObject({
  internalOwnerDenylist: z
    .array(
      z
        .string()
        .trim()
        .min(1)
        .max(100)
        .regex(/^[\w.-]+$/),
    )
    .max(1000),
  excludeOtherStudents: z.boolean(),
  enrolmentWindow: z.boolean(),
});
export const DEFAULT_OSS_POLICY: OssPolicyRules = {
  internalOwnerDenylist: [],
  excludeOtherStudents: false,
  enrolmentWindow: false,
};
export interface ClassifierInput {
  readonly githubId: string;
  readonly authorGithubId: string;
  readonly authorLogin: string;
  readonly authorIsBot: boolean;
  readonly ownerLogin: string;
  readonly ownerGithubId: string;
  readonly repositoryId: string;
  readonly ownerType: "User" | "Organization";
  readonly isPrivate: boolean;
  readonly labels: readonly string[];
  readonly createdAt: Date;
  readonly state: "open" | "closed";
  readonly mergedAt: Date | null;
  readonly adminReason: string | null;
}
export interface ClassificationContext {
  readonly verifiedGithubId: string | null;
  readonly login: string;
  readonly enrolledAt: Date | null;
  readonly otherStudentGithubIds: ReadonlySet<string>;
}
export interface Classification {
  readonly qualifying: boolean;
  readonly external: boolean;
  readonly disqualifyReason: PrDisqualifyReason | null;
}
export function classifyPr(
  pr: ClassifierInput,
  context: ClassificationContext,
  rules: OssPolicyRules,
): Classification {
  const owner = pr.ownerLogin.toLowerCase();
  const selfOwned =
    owner === context.login.toLowerCase() || pr.ownerGithubId === context.verifiedGithubId;
  const excluded =
    rules.internalOwnerDenylist.some((login) => login.toLowerCase() === owner) ||
    (rules.excludeOtherStudents && context.otherStudentGithubIds.has(pr.ownerGithubId));
  const external = !selfOwned && !excluded;
  const reason: PrDisqualifyReason | null = pr.adminReason
    ? "admin_disqualified"
    : selfOwned
      ? "self_owned"
      : excluded
        ? "excluded_owner"
        : pr.authorIsBot || /\[bot\]$/i.test(pr.authorLogin)
          ? "bot"
          : pr.labels.some((label) => /^(spam|invalid)$/i.test(label))
            ? "spam_label"
            : rules.enrolmentWindow && context.enrolledAt && pr.createdAt < context.enrolledAt
              ? "before_window"
              : null;
  return {
    external,
    disqualifyReason: reason,
    qualifying:
      !reason &&
      !pr.isPrivate &&
      context.verifiedGithubId !== null &&
      pr.authorGithubId === context.verifiedGithubId,
  };
}
export interface OssCounts {
  readonly totalQualifying: number;
  readonly open: number;
  readonly merged: number;
  readonly closedUnmerged: number;
  readonly reposCount: number;
  readonly orgsCount: number;
  readonly mergedExternalVerified: number;
  readonly lastPrAt: Date | null;
}
export function countPrs(
  prs: readonly ClassifierInput[],
  context: ClassificationContext,
  rules: OssPolicyRules,
): OssCounts {
  const unique = [...new Map(prs.map((pr) => [pr.githubId, pr])).values()];
  const qualifying = unique.filter((pr) => classifyPr(pr, context, rules).qualifying);
  const merged = qualifying.filter((pr) => pr.mergedAt !== null).length;
  return {
    totalQualifying: qualifying.length,
    open: qualifying.filter((pr) => pr.state === "open" && pr.mergedAt === null).length,
    merged,
    closedUnmerged: qualifying.filter((pr) => pr.state === "closed" && pr.mergedAt === null).length,
    reposCount: new Set(qualifying.map((pr) => pr.repositoryId)).size,
    orgsCount: new Set(
      qualifying.filter((pr) => pr.ownerType === "Organization").map((pr) => pr.ownerGithubId),
    ).size,
    mergedExternalVerified: merged,
    lastPrAt: qualifying.reduce<Date | null>(
      (latest, pr) => (!latest || pr.createdAt > latest ? pr.createdAt : latest),
      null,
    ),
  };
}
