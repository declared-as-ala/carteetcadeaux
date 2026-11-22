FROM node:24-alpine AS build
WORKDIR /repo
RUN corepack enable && for i in 1 2 3 4; do corepack prepare pnpm@12.9.1 --activate && break; sleep 5; done
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml tsconfig.base.json ./
COPY apps/api ./apps/api
RUN for i in 1 2 3 4; do pnpm install --filter @av/api... --no-frozen-lockfile && break; sleep 5; done \
 && pnpm --filter @av/api exec prisma generate && pnpm --filter @av/api build

FROM node:24-alpine
WORKDIR /repo
ENV NODE_ENV=production
COPY --from=build /repo /repo
USER node
EXPOSE 4000
# Les migrations sont appliquees explicitement par le deploiement (voir docs/DEPLOY_RUNBOOK.md).
CMD ["node", "apps/api/dist/main.js"]
