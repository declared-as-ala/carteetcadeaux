FROM node:24-alpine AS build
WORKDIR /repo
RUN corepack enable
COPY package.json pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/web ./apps/web
RUN pnpm install --filter @av/web... --no-frozen-lockfile
ARG API_URL=http://api:4000
ENV API_URL=$API_URL
RUN pnpm --filter @av/web build

FROM node:24-alpine
WORKDIR /repo
ENV NODE_ENV=production
COPY --from=build /repo /repo
EXPOSE 3000
CMD ["pnpm", "--filter", "@av/web", "start"]
