# syntax=docker/dockerfile:1.7
FROM node:24-bookworm-slim AS build
ENV PNPM_HOME=/pnpm NEXT_TELEMETRY_DISABLED=1
ENV PATH=$PNPM_HOME:$PATH
RUN corepack enable && corepack prepare pnpm@11.24.0 --activate
WORKDIR /app
COPY . .
RUN --mount=type=cache,id=campus-pnpm,target=/pnpm/store,sharing=locked pnpm install --frozen-lockfile
RUN pnpm -F worker build
RUN pnpm --filter worker exec node standalone.mjs /out

FROM scratch AS sourcemaps
COPY --from=build /app/apps/worker/dist /worker

FROM node:24-bookworm-slim AS runtime
ENV NODE_ENV=production WORKER_HEALTH_PORT=3001
WORKDIR /app
COPY --from=build --chown=node:node /out ./
USER node
EXPOSE 3001
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=3 CMD node -e 'fetch("http://127.0.0.1:"+process.env.WORKER_HEALTH_PORT+"/ready").then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))'
CMD ["node", "--enable-source-maps", "apps/worker/dist/index.js"]
