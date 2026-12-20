# Build from the monorepo root context (workspace deps @nexus/* require it):
#   docker build -f services/order-service/Dockerfile -t order-service .
# Uses `turbo prune` so only order-service + its workspace deps are copied.
FROM node:24-alpine AS base
RUN corepack enable && corepack prepare pnpm@11 --activate
WORKDIR /app

FROM base AS pruner
COPY . .
RUN turbo prune order-service --docker || pnpm dlx turbo@2 prune order-service --docker

FROM base AS builder
COPY --from=pruner /app/out/json/ ./
# pnpm install runs order-service's postinstall (`prisma generate`), so the
# schema must be present before dependencies are installed.
COPY --from=pruner /app/out/full/services/order-service/prisma ./services/order-service/prisma
RUN pnpm install --frozen-lockfile
COPY --from=pruner /app/out/full/ ./
RUN pnpm --filter order-service exec prisma generate \
  && pnpm --filter order-service build

FROM node:24-alpine AS runner
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@11 --activate
ENV NODE_ENV=production
USER node
COPY --from=builder --chown=node:node /app ./
EXPOSE 5002
# Deploy-time commands (Render pre-deploy or one-off job) with runtime env:
#   pnpm --filter order-service exec prisma migrate deploy
#   pnpm --filter order-service run db:constraints
CMD ["node", "services/order-service/dist/server.js"]
