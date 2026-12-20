FROM node:24-alpine AS build
WORKDIR /repo
RUN corepack enable && for i in 1 2 3 4; do corepack prepare pnpm@12.9.1 --activate && break; sleep 5; done
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml tsconfig.base.json ./
COPY apps/web ./apps/web
RUN for i in 1 2 3 4; do pnpm install --filter @av/web... --no-frozen-lockfile && break; sleep 5; done
ARG API_URL=http://api:4000
ENV API_URL=$API_URL
RUN pnpm --filter @av/web build

FROM node:24-alpine
WORKDIR /repo
ARG API_URL=http://api:4000
ENV NODE_ENV=production API_URL=$API_URL
COPY --from=build /repo /repo
WORKDIR /repo/apps/web
USER node
EXPOSE 3000
CMD ["node", "node_modules/next/dist/bin/next", "start", "-p", "3000"]
