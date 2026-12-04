import { AdminUserInput, PasswordChangeInput, TimezoneInput, VisitInput } from '@hc/shared';
import { and, desc, eq, ne } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Db } from '../../db/client';
import { sessions, users, visits } from '../../db/schema';
import { conflict, IdParams, isUniqueViolation, notFound, parse } from '../../lib/http';
import { hashPassword, hashToken, verifyPassword } from '../auth/crypto';
import { SESSION_COOKIE } from '../auth/plugin';
import { createUser } from '../auth/service';
import { blockDemo, type DemoConfig } from '../demo/service';

async function requireAdmin(req: FastifyRequest, reply: FastifyReply) {
  if (req.user?.role !== 'ADMIN') {
    return reply.code(403).send({ code: 'FORBIDDEN', message: '관리자만 할 수 있어요' });
  }
}

const ActiveBody = z.object({ active: z.boolean() });

export function accountRoutes(app: FastifyInstance, db: Db, demo?: DemoConfig | null) {
  const noDemo = blockDemo(demo, '체험 계정에서는 바꿀 수 없어요');
  // ---------- 내 계정 (SCR-07 계정) ----------
  app.patch('/api/me', { preHandler: noDemo }, async (req, reply) => {
    const body = parse(TimezoneInput, req.body, reply);
    if (!body) return;
    await db.update(users).set({ timezone: body.timezone }).where(eq(users.id, req.user!.id));
    return { user: { ...req.user!, timezone: body.timezone } };
  });

  /** 비밀번호 변경. 다른 기기의 로그인은 모두 끊는다 */
  app.post('/api/me/password', { preHandler: noDemo }, async (req, reply) => {
    const body = parse(PasswordChangeInput, req.body, reply);
    if (!body) return;
    const [u] = await db.select().from(users).where(eq(users.id, req.user!.id));
    if (!u || !(await verifyPassword(u.passwordHash, body.current))) {
      return reply
        .code(400)
        .send({ code: 'WRONG_PASSWORD', message: '지금 비밀번호가 맞지 않아요', field: 'current' });
    }
    await db
      .update(users)
      .set({ passwordHash: await hashPassword(body.next) })
      .where(eq(users.id, u.id));
    const token = req.cookies[SESSION_COOKIE];
    await db
      .delete(sessions)
      .where(
        and(
          eq(sessions.userId, u.id),
          token ? ne(sessions.tokenHash, hashToken(token)) : undefined,
        ),
      );
    return reply.code(204).send();
  });

  // ---------- 진료일 (SCR-14) ----------
  app.get('/api/visits', async (req) => {
    const rows = await db
      .select({ id: visits.id, visitDate: visits.visitDate, memo: visits.memo })
      .from(visits)
      .where(eq(visits.userId, req.user!.id))
      .orderBy(desc(visits.visitDate));
    return { visits: rows };
  });

  app.post('/api/visits', async (req, reply) => {
    const body = parse(VisitInput, req.body, reply);
    if (!body) return;
    try {
      const [row] = await db
        .insert(visits)
        .values({ userId: req.user!.id, ...body })
        .returning({ id: visits.id, visitDate: visits.visitDate, memo: visits.memo });
      return reply.code(201).send({ visit: row });
    } catch (e) {
      if (isUniqueViolation(e)) return conflict(reply, 'DUPLICATE_VISIT', '그 날짜는 이미 있어요');
      throw e;
    }
  });

  app.patch('/api/visits/:id', async (req, reply) => {
    const p = parse(IdParams, req.params, reply);
    if (!p) return;
    const body = parse(VisitInput, req.body, reply);
    if (!body) return;
    try {
      const rows = await db
        .update(visits)
        .set(body)
        .where(and(eq(visits.id, p.id), eq(visits.userId, req.user!.id)))
        .returning({ id: visits.id, visitDate: visits.visitDate, memo: visits.memo });
      if (rows.length === 0) return notFound(reply);
      return { visit: rows[0] };
    } catch (e) {
      if (isUniqueViolation(e)) return conflict(reply, 'DUPLICATE_VISIT', '그 날짜는 이미 있어요');
      throw e;
    }
  });

  app.delete('/api/visits/:id', async (req, reply) => {
    const p = parse(IdParams, req.params, reply);
    if (!p) return;
    const rows = await db
      .delete(visits)
      .where(and(eq(visits.id, p.id), eq(visits.userId, req.user!.id)))
      .returning({ id: visits.id });
    if (rows.length === 0) return notFound(reply);
    return reply.code(204).send();
  });

  // ---------- 사용자 관리 (관리자). 다른 사람의 건강 기록은 볼 수 없다 ----------
  app.register(async (admin) => {
    admin.addHook('preHandler', requireAdmin);

    admin.get('/api/admin/users', async () => {
      const rows = await db
        .select({
          id: users.id,
          loginId: users.loginId,
          role: users.role,
          active: users.active,
          createdAt: users.createdAt,
        })
        .from(users)
        .orderBy(users.id);
      return { users: rows };
    });

    admin.post('/api/admin/users', async (req, reply) => {
      const body = parse(AdminUserInput, req.body, reply);
      if (!body) return;
      try {
        const u = await createUser(db, body);
        return reply.code(201).send({ user: u });
      } catch (e) {
        if (isUniqueViolation(e))
          return conflict(reply, 'DUPLICATE_LOGIN_ID', '이미 있는 아이디예요');
        throw e;
      }
    });

    admin.patch('/api/admin/users/:id', async (req, reply) => {
      const p = parse(IdParams, req.params, reply);
      if (!p) return;
      const body = parse(ActiveBody, req.body, reply);
      if (!body) return;
      if (p.id === req.user!.id) {
        return reply.code(400).send({ code: 'SELF', message: '내 계정은 여기서 끌 수 없어요' });
      }
      const rows = await db
        .update(users)
        .set({ active: body.active })
        .where(eq(users.id, p.id))
        .returning({ id: users.id, active: users.active });
      if (rows.length === 0) return notFound(reply);
      if (!body.active) await db.delete(sessions).where(eq(sessions.userId, p.id));
      return { user: rows[0] };
    });
  });
}
