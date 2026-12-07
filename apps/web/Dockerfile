# syntax=docker/dockerfile:1.7
FROM node:24-bookworm-slim AS build
ENV PNPM_HOME=/pnpm NEXT_TELEMETRY_DISABLED=1
ENV PATH=$PNPM_HOME:$PATH
RUN corepack enable && corepack prepare pnpm@11.24.0 --activate
WORKDIR /app
COPY . .
RUN --mount=type=cache,id=campus-pnpm,target=/pnpm/store,sharing=locked pnpm install --frozen-lockfile
RUN pnpm -F web build

FROM scratch AS sourcemaps
COPY --from=build /app/apps/web/.next /web

FROM node:24-bookworm-slim AS runtime
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
WORKDIR /app
COPY --from=build --chown=node:node /app/apps/web/.next/standalone ./
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=3 CMD node -e 'fetch("http://127.0.0.1:"+process.env.PORT+"/api/ready").then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))'
CMD ["node", "--enable-source-maps", "apps/web/start-production.mjs"]
