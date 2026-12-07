# Supabase setup (database and storage)

For whoever creates the Supabase projects. Why it is set up this way: [ADR-0009](../adr/0009-supabase-vercel-no-docker.md).

You need: a Supabase account with access to the team's organization, Node 24 + pnpm (see the
README), and `psql` (`brew install libpq`, then add `$(brew --prefix libpq)/bin` to your `PATH`).

## 1. Create the projects

Create two projects in the same region (choose the region closest to the users and use it for
production too):

| Project            | App database       | Used by                              |
| ------------------ | ------------------ | ------------------------------------ |
| `campus-msot-dev`  | `campus_msot_dev`  | `pnpm dev`, seeds, e2e, perf         |
| `campus-msot-test` | `campus_msot_test` | integration tests (`pnpm test`) only |

Production gets its own project later, created the same way. Never reuse dev or test for it.

For each project write down, in your password manager:

- the **project ref**: the 20-character id in `https://<ref>.supabase.co`;
- the **database password** of the `postgres` user (set when creating the project);
- the **region** host of the pooler, shown under **Connect** (e.g. `aws-0-<region>.pooler.supabase.com`).

## 2. Create the roles and the app database

Generate two passwords per project. Hex avoids characters that need URL-encoding:

```sh
openssl rand -hex 24   # campus_owner
openssl rand -hex 24   # campus_app
```

Run the setup SQL as the `postgres` user against the default `postgres` database, through the
session pooler (port 5432). Repeat for the test project with `database=campus_msot_test`:

```sh
psql "postgres://postgres.<ref>:<postgres_password>@aws-0-<region>.pooler.supabase.com:5432/postgres?sslmode=require" \
  -v ON_ERROR_STOP=1 \
  -v owner_password=<campus_owner_password> \
  -v app_password=<campus_app_password> \
  -v database=campus_msot_dev \
  -f packages/db/setup/roles-and-database.sql
```

It is idempotent: re-running it only resets the two role passwords to the values you pass.

Check that the app roles can connect to the new database:

```sh
psql "postgres://campus_owner.<ref>:<campus_owner_password>@aws-0-<region>.pooler.supabase.com:5432/campus_msot_dev?sslmode=require" -c "select current_user, current_database()"
```

If this fails with an error about the database or tenant, the pooler does not route to the extra
database: use the direct connection string from **Connect** instead (host `db.<ref>.supabase.co`;
it needs IPv6 or Supabase's IPv4 add-on) and tell the team (ADR-0009, open item 1).

## 3. Fill in `.env`

`cp .env.example .env`, then fill in (the comments in `.env.example` show the exact format):

| Variable                     | Value                                                                   |
| ---------------------------- | ----------------------------------------------------------------------- |
| `DATABASE_URL`               | dev project, `campus_app.<ref>`, port 5432, `/campus_msot_dev`          |
| `DATABASE_URL_MIGRATOR`      | dev project, `campus_owner.<ref>`, port 5432, `/campus_msot_dev`        |
| `TEST_DATABASE_URL`          | test project, `campus_app.<test_ref>`, port 5432, `/campus_msot_test`   |
| `TEST_DATABASE_URL_MIGRATOR` | test project, `campus_owner.<test_ref>`, port 5432, `/campus_msot_test` |
| `DB_RESET_ALLOWED_PROJECTS`  | `<ref>,<test_ref>` (dev and test only, never production)                |
| `SUPABASE_URL`               | `https://<ref>.supabase.co` (dev project)                               |
| `SUPABASE_SERVICE_ROLE_KEY`  | dev project, **Project Settings → API keys → service_role** (secret)    |

Keep `?sslmode=require&uselibpqcompat=true` at the end of every database URL.

## 4. Migrate and seed

```sh
pnpm db:migrate               # dev database
pnpm db:migrate --test        # test database
pnpm db:seed:prod-bootstrap   # settings defaults
pnpm db:seed:dev              # DEMO data, dev only
```

If migration 0000 fails on `CREATE EXTENSION`, report it (ADR-0009, open item 3).

## 5. Storage

In the dev project open **Storage** and create the buckets a feature needs. Keep buckets
**private** unless the files are meant to be public; the app hands out short-lived signed URLs
through `@campus-msot/core/storage`. Create the same buckets in production at launch.

| Bucket          | Access  | Used by                                                                |
| --------------- | ------- | ---------------------------------------------------------------------- |
| `product-media` | Private | Product logos (≤1 MB) and screenshots (≤2 MB, up to 5): PNG, JPG, WebP |

Product images are shown through 10-minute signed URLs, so the web app's Content Security Policy
allows images from `SUPABASE_URL`. Without `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` the product
pages still work, just without images, and uploads show "Image storage is not available".

## 6. Share access with the team

- Share connection strings and keys only through the team's password manager or secret store.
  Never in chat, issues, commits or screenshots.
- Each developer copies the values into their own `.env` (git-ignored).
- For Vercel, set the variables in the Vercel project instead: [vercel.md](vercel.md).
- For CI nothing is needed: CI uses its own throwaway Postgres service.

## 7. Report back

Tell the team the result of the three checks from ADR-0009: pooler routing to the extra database
(step 2), backups/PITR covering `campus_msot_*` (Supabase dashboard → Database → Backups, or ask
Supabase support), and the extensions in migration 0000 (step 4).
