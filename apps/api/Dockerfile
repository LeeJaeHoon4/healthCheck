# 저장소 루트에서 빌드: docker build -f apps/api/Dockerfile -t hc-api .
FROM node:22-slim AS build
WORKDIR /repo
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/api/package.json apps/api/
COPY packages/shared/package.json packages/shared/
RUN pnpm install --frozen-lockfile --filter "@hc/api..."
COPY packages/shared packages/shared
COPY apps/api apps/api
RUN pnpm --filter @hc/api build \
 && pnpm --filter @hc/api deploy --prod --legacy /out \
 && rm -rf /out/src /out/test \
 && cp -r apps/api/dist apps/api/drizzle /out/

FROM node:22-slim
ENV NODE_ENV=production \
    MIGRATIONS_DIR=/app/drizzle
WORKDIR /app
COPY --from=build --chown=node:node /out /app
USER node
EXPOSE 3000
# 시작할 때 DB 마이그레이션을 먼저 적용한다
CMD ["sh", "-c", "node dist/db/migrate.js && exec node dist/server.js"]
