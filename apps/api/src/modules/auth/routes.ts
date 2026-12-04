import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Db } from '../../db/client';
import { type CookieOptions, requireAuth, SESSION_COOKIE, sessionCookie } from './plugin';
import { type DemoConfig } from '../demo/service';
import { eq } from 'drizzle-orm';
import { users } from '../../db/schema';
import { login, logout, startSession, toAuthUser } from './service';

const LoginBody = z.object({
  loginId: z.string().trim().min(1).max(50),
  password: z.string().min(1).max(200),
});

export function authRoutes(
  app: FastifyInstance,
  db: Db,
  cookie: CookieOptions,
  loginRateLimit: number,
  demo?: DemoConfig | null,
) {
  const withDemo = <T extends { loginId: string }>(u: T) => ({
    ...u,
    isDemo: !!demo && u.loginId === demo.loginId,
  });

  /** 로그인 화면에 '데모 체험해보기' 버튼을 보일지 */
  app.get('/api/demo', async () => ({ enabled: !!demo }));

  /** '데모 체험해보기': 비밀번호 없이 체험 계정으로 로그인 (세션 1일) */
  app.post(
    '/api/auth/demo',
    { config: { rateLimit: { max: loginRateLimit, timeWindow: '1 minute' } } },
    async (req, reply) => {
      if (!demo) return reply.code(404).send({ code: 'NOT_FOUND', message: '체험 계정이 없어요' });
      const [u] = await db.select().from(users).where(eq(users.loginId, demo.loginId));
      if (!u || !u.active) {
        return reply.code(503).send({
          code: 'DEMO_NOT_READY',
          message: '체험 계정을 준비 중이에요. 잠시 뒤 다시 눌러 주세요',
        });
      }
      const s = await startSession(db, u, req.headers['user-agent'], new Date(), 1);
      reply.setCookie(SESSION_COOKIE, s.token, sessionCookie(cookie, s.expiresAt));
      return { user: withDemo(toAuthUser(u)) };
    },
  );

  app.post(
    '/api/auth/login',
    { config: { rateLimit: { max: loginRateLimit, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const body = LoginBody.safeParse(req.body);
      if (!body.success) {
        return reply
          .code(400)
          .send({ code: 'VALIDATION', message: '아이디와 비밀번호를 입력해 주세요' });
      }
      const result = await login(db, { ...body.data, userAgent: req.headers['user-agent'] });
      if (!result.ok) {
        if (result.reason === 'LOCKED') {
          return reply.code(423).send({
            code: 'LOCKED',
            message: '로그인을 5번 잘못해서 10분 동안 잠겼어요',
            lockedUntil: result.lockedUntil.toISOString(),
          });
        }
        return reply
          .code(401)
          .send({ code: 'INVALID_CREDENTIALS', message: '아이디 또는 비밀번호가 맞지 않아요' });
      }
      reply.setCookie(SESSION_COOKIE, result.token, sessionCookie(cookie, result.expiresAt));
      return { user: withDemo(result.user) };
    },
  );

  app.post('/api/auth/logout', async (req, reply) => {
    const token = req.cookies[SESSION_COOKIE];
    if (token) await logout(db, token);
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return reply.code(204).send();
  });

  app.get('/api/me', { preHandler: requireAuth }, async (req) => ({
    user: withDemo(req.user!),
  }));
}
