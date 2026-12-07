import { randomUUID } from "node:crypto";

import { expect, it } from "vitest";

import { createLogger, requestIdFor, withLogContext } from "./index";

it("isolates concurrent request log context and rejects arbitrary caller identifiers", async () => {
  const output: string[] = [];
  const logger = createLogger({
    name: "context",
    destination: {
      write: (line: string) => {
        output.push(line);
      },
    },
  });
  const ids = [randomUUID(), randomUUID()];
  await Promise.all(
    ids.map((id) =>
      withLogContext(id, async () => {
        await new Promise<void>((resolve) => setImmediate(resolve));
        logger.info({ event: "request.checked" }, "checked");
      }),
    ),
  );
  const rows = output.map((line) => JSON.parse(line) as { requestId: string });
  for (const line of output) expect(line.match(/"requestId":/g)).toHaveLength(1);
  expect(rows.map((row) => row.requestId).sort()).toEqual([...ids].sort());
  expect(requestIdFor("DEMO-Person-Name")).toMatch(/^[0-9a-f-]{36}$/);
});
