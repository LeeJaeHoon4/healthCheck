import { futureError, localDate, MealInput } from '@hc/shared';
import { and, asc, between, eq, isNotNull, isNull, ne } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { Db } from '../../db/client';
import { glucoseReadings, meals } from '../../db/schema';
import {
  badRequest,
  conflict,
  DateRangeQuery,
  IdParams,
  isUniqueViolation,
  notFound,
  parse,
} from '../../lib/http';
import { syncDinnerPost } from '../notifications/dinnerPost';

const DUP_MESSAGE = (label: string) => `오늘 ${label}은 이미 기록했어요`;
const MEAL_LABEL = { BREAKFAST: '아침', LUNCH: '점심', DINNER: '저녁', SNACK: '간식' } as const;

export function mealRoutes(app: FastifyInstance, db: Db) {
  const findOwn = (userId: number, id: number) =>
    db
      .select()
      .from(meals)
      .where(and(eq(meals.id, id), eq(meals.userId, userId)))
      .then((r) => r[0]);

  /** 같은 날 같은 끼니(간식 제외)가 있는지 */
  const findDuplicate = async (
    userId: number,
    recordDate: string,
    type: string,
    exceptId?: number,
  ) => {
    if (type === 'SNACK') return undefined;
    const [row] = await db
      .select({ id: meals.id })
      .from(meals)
      .where(
        and(
          eq(meals.userId, userId),
          eq(meals.recordDate, recordDate),
          eq(meals.type, type as 'BREAKFAST'),
          isNull(meals.deletedAt),
          exceptId ? ne(meals.id, exceptId) : undefined,
        ),
      );
    return row;
  };

  app.get('/api/meals', async (req, reply) => {
    const q = parse(DateRangeQuery, req.query, reply);
    if (!q) return;
    const rows = await db
      .select()
      .from(meals)
      .where(
        and(
          eq(meals.userId, req.user!.id),
          between(meals.recordDate, q.from, q.to),
          isNull(meals.deletedAt),
        ),
      )
      .orderBy(asc(meals.eatenAt));
    return { meals: rows };
  });

  app.get('/api/meals/:id', async (req, reply) => {
    const p = parse(IdParams, req.params, reply);
    if (!p) return;
    const row = await findOwn(req.user!.id, p.id);
    if (!row || row.deletedAt) return notFound(reply);
    return { meal: row };
  });

  app.post('/api/meals', async (req, reply) => {
    const body = parse(MealInput, req.body, reply);
    if (!body) return;
    const user = req.user!;
    const now = new Date();
    const err = futureError(body.eatenAt, now);
    if (err) return badRequest(reply, err, 'eatenAt');

    const recordDate = localDate(body.eatenAt, user.timezone);
    const dup = await findDuplicate(user.id, recordDate, body.type);
    if (dup) {
      return conflict(reply, 'DUPLICATE_MEAL', DUP_MESSAGE(MEAL_LABEL[body.type]), {
        existingId: dup.id,
      });
    }

    try {
      const result = await db.transaction(async (tx) => {
        const [meal] = await tx
          .insert(meals)
          .values({
            userId: user.id,
            type: body.type,
            eatenAt: body.eatenAt,
            menu: body.skipped ? '' : body.menu,
            skipped: body.skipped,
            recordDate,
          })
          .returning();
        const sched = await syncDinnerPost(tx, meal!, now);
        return { meal: meal!, ...sched };
      });
      return reply.code(201).send(result);
    } catch (e) {
      if (isUniqueViolation(e)) {
        return conflict(reply, 'DUPLICATE_MEAL', DUP_MESSAGE(MEAL_LABEL[body.type]));
      }
      throw e;
    }
  });

  app.patch('/api/meals/:id', async (req, reply) => {
    const p = parse(IdParams, req.params, reply);
    if (!p) return;
    const body = parse(MealInput, req.body, reply);
    if (!body) return;
    const user = req.user!;
    const now = new Date();
    const existing = await findOwn(user.id, p.id);
    if (!existing || existing.deletedAt) return notFound(reply);
    const err = futureError(body.eatenAt, now);
    if (err) return badRequest(reply, err, 'eatenAt');

    const recordDate = localDate(body.eatenAt, user.timezone);
    const dup = await findDuplicate(user.id, recordDate, body.type, p.id);
    if (dup) {
      return conflict(reply, 'DUPLICATE_MEAL', DUP_MESSAGE(MEAL_LABEL[body.type]), {
        existingId: dup.id,
      });
    }

    try {
      return await db.transaction(async (tx) => {
        const [meal] = await tx
          .update(meals)
          .set({
            type: body.type,
            eatenAt: body.eatenAt,
            menu: body.skipped ? '' : body.menu,
            skipped: body.skipped,
            recordDate,
          })
          .where(eq(meals.id, p.id))
          .returning();
        // 연결된 혈당은 식사 날짜를 따른다
        if (recordDate !== existing.recordDate) {
          await tx
            .update(glucoseReadings)
            .set({ recordDate })
            .where(and(eq(glucoseReadings.userId, user.id), eq(glucoseReadings.mealId, p.id)));
        }
        const sched = await syncDinnerPost(tx, meal!, now);
        return { meal: meal!, ...sched };
      });
    } catch (e) {
      if (isUniqueViolation(e)) {
        return conflict(reply, 'DUPLICATE_MEAL', DUP_MESSAGE(MEAL_LABEL[body.type]));
      }
      throw e;
    }
  });

  /**
   * 소프트 삭제. 연결된 혈당은 남기고(meal_id 유지), 조회할 때 삭제된 식사는 연결 없음으로 본다.
   * 되돌리면 연결도 그대로 돌아온다.
   */
  app.delete('/api/meals/:id', async (req, reply) => {
    const p = parse(IdParams, req.params, reply);
    if (!p) return;
    const user = req.user!;
    const existing = await findOwn(user.id, p.id);
    if (!existing || existing.deletedAt) return notFound(reply);
    await db.transaction(async (tx) => {
      const [meal] = await tx
        .update(meals)
        .set({ deletedAt: new Date() })
        .where(eq(meals.id, p.id))
        .returning();
      await syncDinnerPost(tx, meal!, new Date());
    });
    return reply.code(204).send();
  });

  app.post('/api/meals/:id/restore', async (req, reply) => {
    const p = parse(IdParams, req.params, reply);
    if (!p) return;
    const user = req.user!;
    const [existing] = await db
      .select()
      .from(meals)
      .where(and(eq(meals.id, p.id), eq(meals.userId, user.id), isNotNull(meals.deletedAt)));
    if (!existing) return notFound(reply);
    const dup = await findDuplicate(user.id, existing.recordDate, existing.type, p.id);
    if (dup) {
      return conflict(reply, 'DUPLICATE_MEAL', '같은 끼니가 새로 기록돼 있어서 되돌릴 수 없어요');
    }
    const now = new Date();
    return db.transaction(async (tx) => {
      const [meal] = await tx
        .update(meals)
        .set({ deletedAt: null })
        .where(eq(meals.id, p.id))
        .returning();
      const sched = await syncDinnerPost(tx, meal!, now);
      return { meal: meal!, notifyAt: sched.notifyAt };
    });
  });
}
