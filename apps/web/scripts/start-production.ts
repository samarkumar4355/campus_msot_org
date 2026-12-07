import { parseArgs } from "node:util";

import { EnvValidationError, loadServerEnv } from "@campus-msot/config/env";

Object.assign(process.env, { NODE_ENV: "production" });
try {
  const { values } = parseArgs({
    options: { hostname: { type: "string" }, port: { type: "string" } },
  });
  if (values.hostname) process.env.HOSTNAME = values.hostname;
  if (values.port) {
    if (!/^\d+$/.test(values.port) || Number(values.port) < 1 || Number(values.port) > 65535)
      throw new Error("PORT");
    process.env.PORT = values.port;
  }
  loadServerEnv();
} catch (error) {
  process.stderr.write(
    `${error instanceof EnvValidationError ? error.message : "Invalid production start arguments"}\n`,
  );
  process.exit(1);
}

// The generated standalone server owns HTTP startup after configuration has passed validation.
const server = new URL("./server.js", import.meta.url);
await import(server.href);
