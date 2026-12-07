import { runMigrations } from "../src/migrate";

async function main(): Promise<void> {
  const value = process.env.DATABASE_URL_MIGRATOR;
  if (
    !value ||
    !URL.canParse(value) ||
    !["postgres:", "postgresql:"].includes(new URL(value).protocol)
  ) {
    process.stderr.write("DATABASE_URL_MIGRATOR\n");
    process.exitCode = 1;
    return;
  }
  try {
    await runMigrations(value);
    process.stdout.write("Release migrations completed\n");
  } catch {
    process.stderr.write("Release migration failed; rollout must remain stopped\n");
    process.exitCode = 1;
  }
}
await main();
