FROM node:24-slim AS base
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

FROM base AS deps
COPY package.json package-lock.json ./
RUN npm ci

FROM base AS build
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# The db client is created on import, so the build needs a DATABASE_URL to exist.
# It is never connected to during the build.
ENV DATABASE_URL=postgres://build:build@localhost:5432/build
RUN npm run build && npm run db:build

FROM base AS runner
ENV NODE_ENV=production
ENV HOSTNAME=0.0.0.0
ENV PORT=3000
ENV STORAGE_DIR=/data/recordings

# Coolify runs its health check inside the container with curl.
RUN apt-get update && apt-get install -y --no-install-recommends curl \
  && rm -rf /var/lib/apt/lists/*

# Next standalone output includes only traced runtime files and production dependencies,
# plus bundled migration/seed scripts so `npm run db:setup` works without devDependencies.
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
COPY --from=build --chown=node:node /app/drizzle ./drizzle
COPY --from=build --chown=node:node /app/dist/db ./dist/db
COPY --from=build --chown=node:node /app/scripts/run-db.mjs ./scripts/run-db.mjs

RUN mkdir -p "$STORAGE_DIR" && chown -R node:node "$STORAGE_DIR"
USER node

EXPOSE 3000
CMD ["node", "server.js"]
