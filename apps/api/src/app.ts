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
import type { DemoConfig } from './modules/demo/service';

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
  /** 알림 스케줄러 상태: 꺼짐(null) 또는 마지막 실행 시각 */
  notifier?: () => { enabled: boolean; lastRunAt: Date | null };
  /** 체험 계정 (DEMO_LOGIN_ID·DEMO_PASSWORD를 설정했을 때) */
  demo?: DemoConfig | null;
}

/** 스케줄러가 이 시간 넘게 돌지 않았으면 멈춘 것으로 본다 */
const NOTIFIER_STALE_MS = 5 * 60 * 1000;

export async function buildApp(deps: AppDeps, opts: FastifyServerOptions = {}) {
  const app = Fastify(opts);
  const cookieOpts = { secure: deps.cookieSecure };

  await app.register(cookie);
  await app.register(rateLimit, {
    global: false,
    // 화면에 그대로 보여 줄 수 있게 한국어 메시지와 code를 준다
    errorResponseBuilder: (_req, ctx) => ({
      statusCode: 429,
      code: 'RATE_LIMIT',
      message: `요청이 너무 많아요. ${Math.max(1, Math.ceil(ctx.ttl / 1000))}초 뒤에 다시 시도해 주세요`,
    }),
  });
  registerAuth(app, deps.db, cookieOpts);

  // 외부 가동 감시(UptimeRobot 등)와 배포 확인용. 503이면 문제
  app.get('/healthz', async (_req, reply) => {
    let db: 'ok' | 'down' = 'ok';
    try {
      await deps.ping();
    } catch (err) {
      app.log.error({ err }, 'DB 연결 확인 실패');
      db = 'down';
    }
    const n = deps.notifier?.();
    const notifier = !n?.enabled
      ? 'off'
      : n.lastRunAt && Date.now() - n.lastRunAt.getTime() < NOTIFIER_STALE_MS
        ? 'ok'
        : // 시작 직후 첫 실행 전에는 ok로 본다
          n.lastRunAt == null && process.uptime() < 120
          ? 'ok'
          : 'stale';
    const ok = db === 'ok' && notifier !== 'stale';
    return reply.code(ok ? 200 : 503).send({ status: ok ? 'ok' : 'error', db, notifier });
  });

  authRoutes(app, deps.db, cookieOpts, deps.loginRateLimit ?? 10, deps.demo);

  // 로그인한 사용자만. 모든 조회·수정은 세션의 user_id로만 한다
  await app.register(async (scope) => {
    scope.addHook('preHandler', requireAuth);
    glucoseRoutes(scope, deps.db);
    mealRoutes(scope, deps.db);
    medicationRoutes(scope, deps.db);
    memoRoutes(scope, deps.db);
    settingsRoutes(scope, deps.db);
    recordRoutes(scope, deps.db);
    accountRoutes(scope, deps.db, deps.demo);
    reportRoutes(scope, deps.db);
    pushRoutes(scope, deps.db, deps.push ?? { publicKey: null, send: null }, deps.demo);
  });

  return app;
}
