# Production containers: local acceptance

This example runs the production web and worker locally. It does not provision hosting or authorize deployment. Final legal text (OQ-24) is still missing; draft banners must remain.

Use Node 24 and pnpm 11.24.0. Start the existing disposable PostgreSQL and Mailpit services with `docker compose up -d`. Apply migrations and seed only through the existing guarded local scripts. Images never run migrations or create users.

Create a private, ignored environment file outside the Docker build context. Set `DATABASE_URL` to the existing local `campus_app` database using `host.docker.internal` instead of `localhost`; set SMTP_HOST similarly. Set APP_BASE_URL to `http://localhost:3400`. Use the same application secret as the local database. Set the production-required SMTP authentication and sender, GitHub OAuth credentials plus either GITHUB_SYNC_TOKEN or all three GitHub App variables, SENTRY_DSN, and an immutable SENTRY_RELEASE. Production provider credentials remain owner inputs; DEMO test settings prove only local startup and protocol behavior.

Do not pass DATABASE_URL_MIGRATOR, test DB credentials, or SENTRY_AUTH_TOKEN to runtime containers. Missing or invalid runtime configuration fails startup with variable names only. Public production APP_BASE_URL and Sentry ingestion use HTTPS; HTTP is accepted only for local hosts. The DSN contains a public ingestion key, not a Sentry management token.

```sh
docker build -f apps/web/Dockerfile -t campus-msot-web:local .
docker build -f apps/worker/Dockerfile -t campus-msot-worker:local .
docker compose --env-file /absolute/private/runtime.env -f compose.production.yml config --quiet
docker compose --env-file /absolute/private/runtime.env -f compose.production.yml up -d --no-build --wait
curl --fail http://localhost:3400/api/ready
docker compose --env-file /absolute/private/runtime.env -f compose.production.yml ps
docker compose --env-file /absolute/private/runtime.env -f compose.production.yml down
```

Both images run as `node` (UID 1000), use a minimal Node runtime, and have database-backed healthchecks. The worker additionally checks its queue heartbeat. Compose publishes only web on loopback, drops capabilities, uses a read-only root filesystem and a temporary `/tmp`, and grants no new privileges. `/api/health` is liveness; `/api/ready` is readiness and returns only a status, with 503 on failure. Worker `/ready` stays internal.

`pnpm -F web start` and the web image use the generated `start-production.mjs` launcher. It validates production configuration before importing the standalone HTTP server and exits with status 1 on failure. Next.js instrumentation also validates configuration, but its failure alone does not reliably terminate the Next.js process. The build copies static assets into the standalone output for local production starts.

## Telemetry and source maps

Web and worker report errors with a release and component; request/job IDs correlate logs. Request IDs received at the public boundary are replaced with generated UUIDs. Pino retains its existing secret redaction. Sentry sends only allowlisted error structure, source locations, release, environment, component and UUID request ID. It drops users, cookies, headers, bodies, query strings, breadcrumbs, arbitrary messages, transaction events, logs and metrics. Browser initialization receives only the public ingestion DSN, release and environment. Replay and tracing are disabled.

Server fatal errors and unhandled rejections use a private handler that logs a generic event, flushes the scrubbed envelope and exits with status 1. The SDK's default fatal/rejection console output is disabled; child-process tests verify neither raw error text nor personal canaries reach logs or envelopes.

The web build generates Sentry source maps and debug IDs. It archives browser maps under `apps/web/.next/sentry-artifacts/static` instead of serving them from `/_next/static`. Server maps stay private in the build. With owner-supplied SENTRY_ORG, SENTRY_PROJECT and SENTRY_AUTH_TOKEN, `pnpm -F web build` uploads maps before archiving; without them it produces artifacts without uploading. Never pass the upload token via Docker ARG or ENV. For containers, export the `sourcemaps` target and upload from the approved build environment after owner configuration is supplied. Do not rebuild source files between uploading maps and releasing images.

```sh
docker build -f apps/web/Dockerfile --target sourcemaps --output type=local,dest=/absolute/private/web-artifacts .
docker build -f apps/worker/Dockerfile --target sourcemaps --output type=local,dest=/absolute/private/worker-artifacts .
```

Worker esbuild generates `dist/index.js.map`; Node runs with source-map support. Worker release-based upload must use the matching SENTRY_RELEASE and source URL prefix `app:///apps/worker/dist` for the container's `/app/apps/worker/dist/index.js`. The worker image copies only traced runtime dependencies; build tools and workspace source files stay in the build stage. The local collector tests exercise the real SDK transport and privacy scrubber, but do not prove Sentry project ingestion or remote symbolication. Those require the owner's SENTRY_DSN and authorized build upload credentials.

Legacy URLs return 308 and keep their query parameters. Private destinations still enforce login and authorization. `/communities` goes to the reserved `/practice/roadmaps` path, which continues to the deferred practice placeholder. `/blogs*` returns 410 under the default OQ-19 decision. Active member, campus-admin and HQ paths remain distinct.
