import { sql } from "drizzle-orm";

import { getDb } from "@campus-msot/db";

export async function databaseReady(
  probe: () => Promise<unknown> = () => getDb().execute(sql`SELECT 1`),
  timeoutMs = 1500,
): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      probe(),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error("Readiness timeout")), timeoutMs);
      }),
    ]);
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
