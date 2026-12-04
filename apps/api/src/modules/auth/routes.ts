import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Db } from '../../db/client';
import { type CookieOptions, requireAuth, SESSION_COOKIE, sessionCookie } from './plugin';
import { type DemoConfig } from '../demo/service';
import { login, logout } from './service';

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

  /** 로그인 화면의 '체험 계정으로 둘러보기' (설정했을 때만) */
  app.get('/api/demo', async () =>
    demo ? { enabled: true, loginId: demo.loginId, password: demo.password } : { enabled: false },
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
