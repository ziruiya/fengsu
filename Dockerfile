# syntax=docker/dockerfile:1
# One image for the web service and every scheduled job (docs/infrastructure.md §3). Target: ECS Fargate ARM64.
#   docker build -t fengsu:local .            (pass --platform linux/arm64 for the production architecture)
# The image holds no secrets and no data: configuration arrives as environment variables / Secrets Manager.

FROM node:22-bookworm-slim AS node

# Ubuntu 24.04 ships PostgreSQL 16 client tools (pg_dump must match RDS PG16) and age (backup encryption).
FROM ubuntu:24.04 AS base
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates tini ffmpeg postgresql-client-16 age python3 python3-venv \
 && python3 -m venv /opt/awscli && /opt/awscli/bin/pip install --no-cache-dir awscli \
 && ln -s /opt/awscli/bin/aws /usr/local/bin/aws \
 && apt-get purge -y python3-venv && rm -rf /var/lib/apt/lists/*
COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY --from=node /usr/local/lib/node_modules /usr/local/lib/node_modules
RUN ln -s ../lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm \
 && ln -s ../lib/node_modules/npm/bin/npx-cli.js /usr/local/bin/npx
WORKDIR /app

FROM base AS build
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build

FROM base AS runtime
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
# Dev dependencies stay: the job commands (ops:retention, media:sweep) run TypeScript through tsx.
COPY --from=build --chown=root:root /app /app
USER ubuntu
EXPOSE 3000
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "node_modules/next/dist/bin/next", "start"]
