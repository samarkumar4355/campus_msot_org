import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import { expect, it, vi } from "vitest";

import { schema } from "@campus-msot/db";
import { makeUser } from "@campus-msot/db/test-fixtures";
import { testDb } from "@campus-msot/db/test-harness";

import { sendNotificationJob } from "../jobs/notification";
import { createLogger } from "../log";

import type { Mailer } from "../mail";

it("retries failed notification email safely and skips a delivered notification", async () => {
  const db = testDb();
  const user = await makeUser(db, {
    email: `demo-notification-${randomUUID()}@example.test`,
    status: "active",
  });
  try {
    const [notice] = await db
      .insert(schema.notification)
      .values({
        userId: user.id,
        kind: "work.decision",
        eventKey: randomUUID(),
        payload: { title: "DEMO verified", message: "DEMO visible result", href: "/app/me/work" },
      })
      .returning();
    if (!notice) throw new Error("Missing notification fixture");
    const send = vi
      .fn<Mailer["sendMail"]>()
      .mockRejectedValueOnce(new Error("DEMO SMTP failure"))
      .mockResolvedValue({ messageId: "demo", accepted: [user.email], rejected: [] });
    const mailer: Mailer = { defaultFrom: "demo@example.test", sendMail: send };
    const context = {
      db,
      logger: createLogger({ name: "notification-test" }),
      jobId: randomUUID(),
      attempt: 1,
    };
    await expect(
      sendNotificationJob({ notificationId: notice.id }, context, mailer),
    ).rejects.toMatchObject({ reason: "email_delivery_failed" });
    expect(
      (await db.select().from(schema.notification).where(eq(schema.notification.id, notice.id)))[0]
        ?.emailSentAt,
    ).toBeNull();
    expect(await sendNotificationJob({ notificationId: notice.id }, context, mailer)).toEqual({
      outcome: "sent",
    });
    expect(await sendNotificationJob({ notificationId: notice.id }, context, mailer)).toEqual({
      outcome: "already_sent",
    });
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[1]?.[0].text).toContain("DEMO visible result");
  } finally {
    await db.delete(schema.user).where(eq(schema.user.id, user.id));
  }
});
