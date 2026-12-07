import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { createRequire } from "node:module";

import * as Sentry from "@sentry/node";
import { expect, it } from "vitest";

import { loadServerEnv } from "@campus-msot/config/env";

import { flushTelemetry, initializeTelemetry, reportError } from "./server";

it.each(["exception", "rejection"] as const)(
  "scrubs an unhandled %s before logging and exits after delivery",
  async (kind) => {
    const envelopes: string[] = [];
    const collector = createServer((request, response) => {
      let body = "";
      request.setEncoding("utf8");
      request.on("data", (chunk: string) => {
        body += chunk;
      });
      request.on("end", () => {
        envelopes.push(body);
        response.end("{}");
      });
    });
    await new Promise<void>((resolve) => collector.listen(0, "127.0.0.1", resolve));
    const address = collector.address();
    if (!address || typeof address === "string") throw new Error("Missing collector address");
    try {
      const source = `
      import { initializeTelemetry } from ${JSON.stringify(new URL("./server.ts", import.meta.url).href)};
      import { loadServerEnv } from "@campus-msot/config/env";
      initializeTelemetry(loadServerEnv({NODE_ENV:"test",SENTRY_DSN:"http://public@127.0.0.1:${address.port}/1",SENTRY_RELEASE:"DEMO-fatal"}),"worker");
      setImmediate(() => { ${kind === "exception" ? 'throw new Error("DEMO-private@example.test password=DEMO-private")' : 'void Promise.reject(new Error("DEMO-private@example.test password=DEMO-private"))'}; });
    `;
      const child = spawn(
        process.execPath,
        [
          "--import",
          createRequire(import.meta.url).resolve("tsx/esm"),
          "--input-type=module",
          "-e",
          source,
        ],
        { stdio: ["ignore", "pipe", "pipe"] },
      );
      let logs = "";
      child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
        logs += chunk;
      });
      child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
        logs += chunk;
      });
      const exit = await new Promise<number | null>((resolve, reject) => {
        child.once("error", reject);
        child.once("exit", resolve);
      });
      expect(exit).toBe(1);
      expect(logs).toContain('"event":"runtime.fatal"');
      expect(envelopes).toHaveLength(1);
      expect(envelopes[0]).toContain("DEMO-fatal");
      expect(logs + envelopes.join("")).not.toContain("DEMO-private");
    } finally {
      await new Promise<void>((resolve, reject) =>
        collector.close((error) => (error ? reject(error) : resolve())),
      );
    }
  },
);

it("delivers a real SDK envelope to a local collector with all personal context removed", async () => {
  const bodies: string[] = [];
  const server = createServer((request, response) => {
    let body = "";
    request.setEncoding("utf8");
    request.on("data", (chunk: string) => {
      body += chunk;
    });
    request.on("end", () => {
      bodies.push(body);
      response.writeHead(200);
      response.end("{}");
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Missing collector address");
  const privateText = "DEMO Private Person private@example.test password=NeverSendThis";
  const requestId = randomUUID();
  try {
    initializeTelemetry(
      loadServerEnv({
        NODE_ENV: "test",
        SENTRY_DSN: `http://public@127.0.0.1:${address.port}/1`,
        SENTRY_RELEASE: "demo-tests",
      }),
      "worker",
    );
    Sentry.setUser({ email: "private@example.test", username: privateText });
    Sentry.setExtra("form", { name: privateText, password: "NeverSendThis" });
    Sentry.addBreadcrumb({ message: privateText });
    reportError(new Error(privateText), requestId);
    await flushTelemetry();
    expect(bodies).toHaveLength(1);
    const envelope = bodies[0]!;
    for (const forbidden of [
      "DEMO Private Person",
      "private@example.test",
      "NeverSendThis",
      '"user":',
      '"extra":',
      '"breadcrumbs":',
    ])
      expect(envelope).not.toContain(forbidden);
    expect(envelope).toContain(requestId);
    expect(envelope).toContain('"release":"demo-tests"');
    expect(envelope).toContain('"component":"worker"');
    expect(envelope).toContain('"frames":');
  } finally {
    await Sentry.close(2000);
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
});
