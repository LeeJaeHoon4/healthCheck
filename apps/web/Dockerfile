# 저장소 루트에서 빌드: docker build -f apps/web/Dockerfile -t hc-web .
# 웹 정적 파일을 Caddy 이미지에 넣는다. Caddy가 HTTPS와 /api 전달을 맡는다
FROM node:22-slim AS build
WORKDIR /repo
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
RUN pnpm install --frozen-lockfile --filter "@hc/web..."
COPY packages/shared packages/shared
COPY apps/web apps/web
RUN pnpm --filter @hc/web build

FROM caddy:2-alpine
COPY deploy/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /repo/apps/web/dist /srv
