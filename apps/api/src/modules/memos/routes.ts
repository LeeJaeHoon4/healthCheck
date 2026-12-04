import { futureError, localDate, MemoInput } from '@hc/shared';
import { and, asc, between, eq, isNotNull, isNull } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { Db } from '../../db/client';
import { memos } from '../../db/schema';
import { badRequest, DateRangeQuery, IdParams, notFound, parse } from '../../lib/http';

export function memoRoutes(app: FastifyInstance, db: Db) {
  const own = (userId: number, id: number) => and(eq(memos.id, id), eq(memos.userId, userId));

  app.get('/api/memos', async (req, reply) => {
    const q = parse(DateRangeQuery, req.query, reply);
    if (!q) return;
    const rows = await db
      .select()
      .from(memos)
      .where(
        and(
          eq(memos.userId, req.user!.id),
          between(memos.recordDate, q.from, q.to),
          isNull(memos.deletedAt),
        ),
      )
      .orderBy(asc(memos.writtenAt));
    return { memos: rows };
  });

  app.get('/api/memos/:id', async (req, reply) => {
    const p = parse(IdParams, req.params, reply);
    if (!p) return;
    const [row] = await db
      .select()
      .from(memos)
      .where(and(own(req.user!.id, p.id), isNull(memos.deletedAt)));
    if (!row) return notFound(reply);
    return { memo: row };
  });

  app.post('/api/memos', async (req, reply) => {
    const body = parse(MemoInput, req.body, reply);
    if (!body) return;
    const err = futureError(body.writtenAt);
    if (err) return badRequest(reply, err, 'writtenAt');
    const user = req.user!;
    const [row] = await db
      .insert(memos)
      .values({ userId: user.id, ...body, recordDate: localDate(body.writtenAt, user.timezone) })
      .returning();
    return reply.code(201).send({ memo: row });
  });

  app.patch('/api/memos/:id', async (req, reply) => {
    const p = parse(IdParams, req.params, reply);
    if (!p) return;
    const body = parse(MemoInput, req.body, reply);
    if (!body) return;
    const err = futureError(body.writtenAt);
    if (err) return badRequest(reply, err, 'writtenAt');
    const user = req.user!;
    const rows = await db
      .update(memos)
      .set({ ...body, recordDate: localDate(body.writtenAt, user.timezone) })
      .where(and(own(user.id, p.id), isNull(memos.deletedAt)))
      .returning();
    if (rows.length === 0) return notFound(reply);
    return { memo: rows[0] };
  });

  app.delete('/api/memos/:id', async (req, reply) => {
    const p = parse(IdParams, req.params, reply);
    if (!p) return;
    const rows = await db
      .update(memos)
      .set({ deletedAt: new Date() })
      .where(and(own(req.user!.id, p.id), isNull(memos.deletedAt)))
      .returning({ id: memos.id });
    if (rows.length === 0) return notFound(reply);
    return reply.code(204).send();
  });

  app.post('/api/memos/:id/restore', async (req, reply) => {
    const p = parse(IdParams, req.params, reply);
    if (!p) return;
    const rows = await db
      .update(memos)
      .set({ deletedAt: null })
      .where(and(own(req.user!.id, p.id), isNotNull(memos.deletedAt)))
      .returning();
    if (rows.length === 0) return notFound(reply);
    return { memo: rows[0] };
  });
}
