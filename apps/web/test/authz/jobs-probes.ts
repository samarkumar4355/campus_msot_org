import { randomUUID } from "node:crypto";

import { transactionQueue } from "@campus-msot/core/jobs";

import { probeDeps, type Probe } from "./hq-probes";

import { retryJobAction } from "@/lib/jobs-actions";

export const JOB_ACTION_PROBES: Readonly<Record<string, Probe>> = {
  "jobs.retry": async (ctx) => {
    const boss = transactionQueue(ctx.tx);
    const jobId = await boss.send(
      "email.send",
      { importJobId: randomUUID(), rowId: randomUUID(), campusId: randomUUID() },
      { retryLimit: 0 },
    );
    if (!jobId) throw new Error("Could not prepare the failed job probe.");
    await boss.fail("email.send", jobId, { message: "email_delivery_failed" });
    return retryJobAction({ queue: "email.send", jobId }, probeDeps(ctx));
  },
};
