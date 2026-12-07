import { eq } from "drizzle-orm";

import { loadServerEnv } from "@campus-msot/config/env";
import { schema } from "@campus-msot/db";

import { sendMail, type Mailer } from "../mail";
import { notificationTemplate } from "../mail/templates";
import { notificationEmailSchema, notificationPayloadSchema } from "../notifications/payload";
import { JobFailureError, type JobContext, type JobDefinition } from "./worker";

export async function sendNotificationJob(
  data: { notificationId: string },
  context: JobContext,
  mailer?: Mailer,
) {
  try {
    return await context.db.transaction(async (tx) => {
      const [row] = await tx
        .select({
          notification: schema.notification,
          email: schema.user.email,
          status: schema.user.status,
        })
        .from(schema.notification)
        .innerJoin(schema.user, eq(schema.user.id, schema.notification.userId))
        .where(eq(schema.notification.id, data.notificationId))
        .for("update", { of: schema.notification });
      if (!row || row.status !== "active") return { outcome: "skipped" };
      if (row.notification.emailSentAt) return { outcome: "already_sent" };
      const payload = notificationPayloadSchema.parse(row.notification.payload);
      const url = new URL(payload.href, loadServerEnv().APP_BASE_URL).href;
      await sendMail(
        { to: row.email, template: "notification", ...notificationTemplate({ ...payload, url }) },
        mailer,
      );
      await tx
        .update(schema.notification)
        .set({ emailSentAt: new Date() })
        .where(eq(schema.notification.id, row.notification.id));
      return { outcome: "sent" };
    });
  } catch {
    throw new JobFailureError("email_delivery_failed");
  }
}
export const notificationEmailJob: JobDefinition<{ notificationId: string }> = {
  name: "email.notification",
  schema: notificationEmailSchema,
  singletonKey: (data) => `notification:${data.notificationId}`,
  handler: sendNotificationJob,
};
