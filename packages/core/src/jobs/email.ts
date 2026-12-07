import { and, eq, inArray, ne } from "drizzle-orm";

import { schema, type Executor } from "@campus-msot/db";

import { ActivationRateLimitError, resendStudentActivationForAdmin } from "../auth/activation";
import { MailDeliveryError } from "../mail";
import { emailJobSchema, emailSingletonKey, type EmailJobData } from "./client";
import { JobFailureError, type JobContext, type JobDefinition } from "./worker";

function unfinishedRow(data: EmailJobData, tx: Executor) {
  return and(
    eq(schema.importJobRow.id, data.rowId),
    eq(schema.importJobRow.jobId, data.importJobId),
    ne(schema.importJobRow.activationOutcome, "sent"),
    inArray(
      schema.importJobRow.jobId,
      tx
        .select({ id: schema.importJob.id })
        .from(schema.importJob)
        .where(
          and(eq(schema.importJob.campusId, data.campusId), eq(schema.importJob.status, "applied")),
        ),
    ),
  );
}

export async function sendImportActivationJob(
  data: EmailJobData,
  context: JobContext,
): Promise<Record<string, unknown>> {
  try {
    return await context.db.transaction(async (tx) => {
      const [row] = await tx
        .select({
          outcome: schema.importJobRow.activationOutcome,
          studentId: schema.student.id,
          campusId: schema.student.campusId,
          email: schema.student.officialEmail,
          fullName: schema.student.fullName,
          status: schema.student.status,
          userId: schema.student.userId,
        })
        .from(schema.importJobRow)
        .innerJoin(schema.importJob, eq(schema.importJob.id, schema.importJobRow.jobId))
        .innerJoin(schema.student, eq(schema.student.id, schema.importJobRow.targetStudentId))
        .where(
          and(
            eq(schema.importJobRow.id, data.rowId),
            eq(schema.importJobRow.jobId, data.importJobId),
            eq(schema.importJobRow.action, "create"),
            eq(schema.importJob.status, "applied"),
            eq(schema.importJob.campusId, data.campusId),
            eq(schema.student.campusId, data.campusId),
          ),
        )
        .for("update", { of: [schema.importJobRow, schema.student] });
      if (!row) {
        await tx
          .update(schema.importJobRow)
          .set({ activationOutcome: "skipped", activationAttemptedAt: new Date() })
          .where(unfinishedRow(data, tx));
        return { outcome: "skipped" };
      }
      if (row.outcome === "sent") return { outcome: "already_sent" };
      if (row.status !== "invited" || row.userId !== null) {
        await tx
          .update(schema.importJobRow)
          .set({ activationOutcome: "skipped", activationAttemptedAt: new Date() })
          .where(eq(schema.importJobRow.id, data.rowId));
        return { outcome: "skipped" };
      }
      await resendStudentActivationForAdmin(tx, {
        studentId: row.studentId,
        campusId: row.campusId,
        email: row.email,
        fullName: row.fullName,
      });
      await tx
        .update(schema.importJobRow)
        .set({ activationOutcome: "sent", activationAttemptedAt: new Date() })
        .where(eq(schema.importJobRow.id, data.rowId));
      return { outcome: "sent" };
    });
  } catch (error) {
    const rateLimited = error instanceof ActivationRateLimitError;
    await context.db
      .update(schema.importJobRow)
      .set({
        activationOutcome: rateLimited ? "rate_limited" : "failed",
        activationAttemptedAt: new Date(),
      })
      .where(unfinishedRow(data, context.db));
    if (rateLimited) throw new JobFailureError("email_rate_limited");
    if (error instanceof MailDeliveryError) throw new JobFailureError("email_delivery_failed");
    throw new JobFailureError("job_failed");
  }
}

export const importActivationJob: JobDefinition<EmailJobData> = {
  name: "email.send",
  schema: emailJobSchema,
  singletonKey: emailSingletonKey,
  handler: sendImportActivationJob,
};
