import { and, count, desc, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";

import { campusCondition, getDb, JOB_RETRY_POLICY, schema, type Executor } from "@campus-msot/db";

import { action, can, ForbiddenError, NotFoundError, project, type Scope } from "../authz";
import { assertValidScope } from "../dal";
import { transactionQueue } from "../jobs/client";
import { notificationPayloadSchema, type NotificationPayload } from "./payload";

export {
  notificationPayloadSchema,
  notificationEmailSchema,
  type NotificationPayload,
} from "./payload";
export interface NotificationView {
  id: string;
  kind: string;
  payload: NotificationPayload;
  readAt: Date | null;
  createdAt: Date;
}

/** Called inside the originating audited action transaction. Queue payload contains only an ID. */
export async function createNotification(
  tx: Executor,
  input: {
    userId: string;
    kind: string;
    eventKey: string;
    payload: NotificationPayload;
  },
): Promise<string> {
  const payload = notificationPayloadSchema.parse(input.payload);
  const [row] = await tx
    .insert(schema.notification)
    .values({ ...input, payload })
    .returning({ id: schema.notification.id });
  if (!row) throw new Error("Notification insert failed.");
  const job = await transactionQueue(tx).send(
    "email.notification",
    { notificationId: row.id },
    {
      ...JOB_RETRY_POLICY,
      singletonKey: `notification:${row.id}`,
    },
  );
  if (!job) throw new Error("Notification email could not be queued.");
  return row.id;
}

function ownRecipient(scope: Scope, db: Executor) {
  assertValidScope(scope);
  if (scope.audience !== "self" || !scope.ownStudentId) throw new NotFoundError();
  return db
    .select({ userId: schema.student.userId })
    .from(schema.student)
    .where(
      and(
        eq(schema.student.id, scope.ownStudentId),
        campusCondition(schema.student.campusId, scope.campusIds),
      ),
    );
}
export async function getOwnNotifications(scope: Scope, page = 1, db: Executor = getDb()) {
  const pageNumber = z.number().int().min(1).max(100000).parse(page);
  const recipient = ownRecipient(scope, db);
  const condition = sql`${schema.notification.userId} in (${recipient})`;
  const [totals] = await db
    .select({
      total: count(),
      unread: sql<number>`count(*) filter (where ${schema.notification.readAt} is null)::integer`,
    })
    .from(schema.notification)
    .where(condition);
  const rows = await db
    .select()
    .from(schema.notification)
    .where(condition)
    .orderBy(desc(schema.notification.createdAt), desc(schema.notification.id))
    .limit(25)
    .offset((pageNumber - 1) * 25);
  const items: NotificationView[] = rows.map((row) => {
    const visible = project(row, "notification", "self");
    if (!visible.id || !visible.kind || !visible.createdAt || visible.readAt === undefined)
      throw new Error("Incomplete notification projection.");
    return {
      id: visible.id,
      kind: visible.kind,
      createdAt: visible.createdAt,
      readAt: visible.readAt,
      payload: notificationPayloadSchema.parse(visible.payload),
    };
  });
  return { items, total: totals?.total ?? 0, unread: totals?.unread ?? 0, page: pageNumber };
}
export async function getUnreadNotificationCount(
  scope: Scope,
  db: Executor = getDb(),
): Promise<number> {
  const recipient = ownRecipient(scope, db);
  const [row] = await db
    .select({ value: count() })
    .from(schema.notification)
    .where(
      and(sql`${schema.notification.userId} in (${recipient})`, isNull(schema.notification.readAt)),
    );
  return row?.value ?? 0;
}
export const markNotificationReadAction = action(
  {
    key: "notification.read",
    module: "profile",
    policy: async (viewer, _input, ctx) => {
      const decision = can(viewer, "profile:read_own", { studentId: viewer.student?.id });
      if (!decision.allowed) throw new ForbiddenError(decision.message, decision.reason);
      return ctx.scopeFor("profile", "write");
    },
    audit: {
      action: "notification.read",
      entityType: "notification",
      entityId: ({ input }) => input.id,
    },
  },
  z.strictObject({ id: z.uuid() }),
  async ({ tx, policy, input }) => {
    const recipient = ownRecipient(policy, tx);
    const [row] = await tx
      .update(schema.notification)
      .set({ readAt: sql`coalesce(${schema.notification.readAt}, now())` })
      .where(
        and(
          eq(schema.notification.id, input.id),
          sql`${schema.notification.userId} in (${recipient})`,
        ),
      )
      .returning({ id: schema.notification.id });
    if (!row) throw new NotFoundError();
    return row;
  },
);
