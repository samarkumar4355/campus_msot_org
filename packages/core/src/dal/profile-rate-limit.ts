import { eq } from "drizzle-orm";

import { schema, type Executor } from "@campus-msot/db";

import { consume, hashRateLimitKey } from "../ratelimit";
import { RuleViolationError } from "./rules";

export const PROFILE_SAVES_PER_HOUR = 30;

export async function consumeProfileSave(
  studentId: string,
  tx: Executor,
  now: Date = new Date(),
): Promise<void> {
  // Use the same lock order as handle changes and onboarding completion.
  await tx
    .select({ id: schema.student.id })
    .from(schema.student)
    .where(eq(schema.student.id, studentId))
    .for("update");
  const result = await consume(
    hashRateLimitKey("profile-save", studentId),
    PROFILE_SAVES_PER_HOUR,
    3600,
    { db: tx, now },
  );
  if (!result.allowed) {
    throw new RuleViolationError(
      `You have reached 30 profile saves this hour. Try again after ${result.resetAt.toISOString()}.`,
      undefined,
      "profile_rate_limited",
    );
  }
}
