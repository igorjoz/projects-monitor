# syntax=docker/dockerfile:1
# Production image (ROADMAP §16.2). Debian slim, not Alpine: the prebuilt binaries of
# better-sqlite3, argon2 and sharp target glibc.

FROM node:24-bookworm-slim AS deps
# Build toolchain for native modules without a prebuilt binary for this Node ABI
# (better-sqlite3 on Node 24, ROADMAP risk R1). Build stages only; the runtime image stays slim.
RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 make g++ \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM deps AS build
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:24-bookworm-slim AS runtime
ARG GIT_SHA=dev
ENV NODE_ENV=production DATA_DIR=/data PORT=3000 GIT_SHA=$GIT_SHA
WORKDIR /app
RUN groupadd -r app && useradd -r -g app -u 10001 app && mkdir -p /data && chown app:app /data
COPY --from=build --chown=app:app /app/node_modules ./node_modules
COPY --from=build --chown=app:app /app/dist ./dist
COPY --from=build --chown=app:app /app/drizzle ./drizzle
COPY --from=build --chown=app:app /app/package.json ./
USER app
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/server/index.js"]
