// pnpm bootstrap:super-admin --email <email> [--name <name>] [--test]
import { loadServerEnv } from "@campus-msot/config/env";
import { createDb, createPool } from "@campus-msot/db";
import { describeDatabaseUrl, runScript } from "@campus-msot/db/cli";

import { bootstrapSuperAdmin } from "../src/auth/bootstrap";

interface CliArgs {
  email: string;
  name?: string;
  test: boolean;
}

function parseArgs(argv: readonly string[]): CliArgs {
  let email = "";
  let name: string | undefined;
  let test = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === "--") continue;
    if (arg === "--test") {
      test = true;
      continue;
    }
    if (arg === "--email") {
      const value = argv[++i];
      if (!value) throw new Error("--email requires a value");
      email = value;
      continue;
    }
    if (arg.startsWith("--email=")) {
      email = arg.slice("--email=".length);
      continue;
    }
    if (arg === "--name") {
      const value = argv[++i];
      if (!value) throw new Error("--name requires a value");
      name = value;
      continue;
    }
    if (arg.startsWith("--name=")) {
      name = arg.slice("--name=".length);
      continue;
    }
    throw new Error(`unknown argument: ${arg}`);
  }

  if (!email.trim()) {
    throw new Error("usage: pnpm bootstrap:super-admin --email <email> [--name <name>] [--test]");
  }
  return { email, ...(name !== undefined ? { name } : {}), test };
}

runScript("bootstrap:super-admin", async () => {
  const args = parseArgs(process.argv.slice(2));
  const env = loadServerEnv();
  const dbUrl = args.test ? env.TEST_DATABASE_URL : env.DATABASE_URL;
  if (!dbUrl) {
    throw new Error(
      `${args.test ? "TEST_DATABASE_URL" : "DATABASE_URL"} is not set (see .env.example)`,
    );
  }

  console.log(`[bootstrap:super-admin] target → ${describeDatabaseUrl(dbUrl)}`);
  const pool = createPool(dbUrl, { max: 1, applicationName: "campus-msot-bootstrap" });
  try {
    const result = await createDb(pool).transaction((tx) =>
      bootstrapSuperAdmin(tx, {
        email: args.email,
        ...(args.name ? { name: args.name } : {}),
        baseURL: env.APP_BASE_URL,
      }),
    );
    console.log(
      `[bootstrap:super-admin] created super_admin grant ${result.grantId} for ${result.email} (audit ${result.auditId})`,
    );
    console.log("Set-password link (single-use, valid for 30 minutes):");
    console.log(result.setPasswordUrl);
  } finally {
    await pool.end();
  }
});
