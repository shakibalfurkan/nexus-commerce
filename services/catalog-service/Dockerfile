# Build from the monorepo root context (workspace deps @nexus/* require it):
#   docker build -f services/catalog-service/Dockerfile -t catalog-service .
# Uses `turbo prune` so only catalog-service + its workspace deps are copied.
FROM node:24-alpine AS base
RUN corepack enable && corepack prepare pnpm@11 --activate
WORKDIR /app

FROM base AS pruner
COPY . .
RUN turbo prune catalog-service --docker || pnpm dlx turbo@2 prune catalog-service --docker

FROM base AS builder
COPY --from=pruner /app/out/json/ ./
RUN pnpm install --frozen-lockfile
COPY --from=pruner /app/out/full/ ./
RUN pnpm --filter catalog-service build

FROM node:24-alpine AS runner
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@11 --activate
ENV NODE_ENV=production
USER node
COPY --from=builder --chown=node:node /app ./
EXPOSE 5001
CMD ["node", "services/catalog-service/dist/server.js"]
