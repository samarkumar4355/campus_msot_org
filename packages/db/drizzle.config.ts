import { defineConfig } from "drizzle-kit";

// drizzle-kit is used ONLY to generate reviewable SQL migrations (`pnpm db:generate`).
// Migrations are applied by `pnpm db:migrate` (src/migrate.ts) as campus_owner. `drizzle-kit push`
// is deliberately not configured (no dbCredentials): schema changes always go through a migration.
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/schema/index.ts",
  out: "./migrations",
  strict: true,
  verbose: true,
  migrations: { schema: "drizzle", table: "__drizzle_migrations" },
});
