import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import Fastify, { type FastifyServerOptions } from 'fastify';
import type { Db } from './db/client';
import { registerAuth } from './modules/auth/plugin';
import { authRoutes } from './modules/auth/routes';

export interface AppDeps {
  db: Db;
  /** DB 연결 확인. 실패하면 throw */
  ping: () => Promise<void>;
  /** 운영(HTTPS)에서는 true */
  cookieSecure: boolean;
  /** 로그인 API의 IP당 분당 요청 수 (기본 10) */
  loginRateLimit?: number;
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

  return app;
}
