import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Db } from '../../db/client';
import { type AuthUser, findSession } from './service';

export const SESSION_COOKIE = 'hc_session';

declare module 'fastify' {
  interface FastifyRequest {
    user: AuthUser | null;
  }
}

export interface CookieOptions {
  secure: boolean;
}

export function sessionCookie(opts: CookieOptions, expiresAt: Date) {
  return {
    httpOnly: true,
    secure: opts.secure,
    sameSite: 'lax' as const,
    path: '/',
    expires: expiresAt,
  };
}

/** 모든 요청에서 세션 쿠키를 읽어 request.user를 채운다 */
export function registerAuth(app: FastifyInstance, db: Db, cookie: CookieOptions) {
  app.decorateRequest('user', null);
  app.addHook('onRequest', async (req, reply) => {
    const token = req.cookies[SESSION_COOKIE];
    if (!token) return;
    const found = await findSession(db, token);
    if (!found) {
      reply.clearCookie(SESSION_COOKIE, { path: '/' });
      return;
    }
    req.user = found.user;
    if (found.extended)
      reply.setCookie(SESSION_COOKIE, token, sessionCookie(cookie, found.expiresAt));
  });
}

/** 로그인이 필요한 라우트의 preHandler */
export async function requireAuth(req: FastifyRequest, reply: FastifyReply) {
  if (!req.user) {
    return reply.code(401).send({ code: 'UNAUTHORIZED', message: '로그인이 필요해요' });
  }
}
