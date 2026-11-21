FROM node:24-alpine AS build
WORKDIR /repo
RUN corepack enable
COPY package.json pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/api ./apps/api
RUN pnpm install --filter @av/api... --no-frozen-lockfile && pnpm --filter @av/api exec prisma generate && pnpm --filter @av/api build

FROM node:24-alpine
WORKDIR /repo
ENV NODE_ENV=production
COPY --from=build /repo /repo
EXPOSE 4000
# Les migrations sont appliquees explicitement par le deploiement (voir docs/DEPLOY_RUNBOOK.md).
CMD ["node", "apps/api/dist/main.js"]
