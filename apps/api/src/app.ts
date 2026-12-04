import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import Fastify, { type FastifyServerOptions } from 'fastify';
import type { Db } from './db/client';
import { accountRoutes } from './modules/account/routes';
import { registerAuth, requireAuth } from './modules/auth/plugin';
import { glucoseRoutes } from './modules/glucose/routes';
import { mealRoutes } from './modules/meals/routes';
import { medicationRoutes } from './modules/medications/routes';
import { memoRoutes } from './modules/memos/routes';
import { pushRoutes } from './modules/push/routes';
import type { SendFn } from './modules/push/service';
import { recordRoutes } from './modules/records/routes';
import { reportRoutes } from './modules/report/routes';
import { settingsRoutes } from './modules/settings/routes';
import { authRoutes } from './modules/auth/routes';

export interface AppDeps {
  db: Db;
  /** DB 연결 확인. 실패하면 throw */
  ping: () => Promise<void>;
  /** 운영(HTTPS)에서는 true */
  cookieSecure: boolean;
  /** 로그인 API의 IP당 분당 요청 수 (기본 10) */
  loginRateLimit?: number;
  /** 웹 푸시. 키가 없으면 publicKey·send가 null */
  push?: { publicKey: string | null; send: SendFn | null };
}

export async function buildApp(deps: AppDeps, opts: FastifyServerOptions = {}) {
  const app = Fastify(opts);
  const cookieOpts = { secure: deps.cookieSecure };

  await app.register(cookie);
  await app.register(rateLimit, { global: false });
  registerAuth(app, deps.db, cookieOpts);

  app.get('/healthz', async (_req, reply) => {
    try {
      await deps.ping();
      return { status: 'ok', db: 'ok' };
    } catch (err) {
      app.log.error({ err }, 'DB 연결 확인 실패');
      return reply.code(503).send({ status: 'error', db: 'down' });
    }
  });

  authRoutes(app, deps.db, cookieOpts, deps.loginRateLimit ?? 10);

  // 로그인한 사용자만. 모든 조회·수정은 세션의 user_id로만 한다
  await app.register(async (scope) => {
    scope.addHook('preHandler', requireAuth);
    glucoseRoutes(scope, deps.db);
    mealRoutes(scope, deps.db);
    medicationRoutes(scope, deps.db);
    memoRoutes(scope, deps.db);
    settingsRoutes(scope, deps.db);
    recordRoutes(scope, deps.db);
    accountRoutes(scope, deps.db);
    reportRoutes(scope, deps.db);
    pushRoutes(scope, deps.db, deps.push ?? { publicKey: null, send: null });
  });

  return app;
}
