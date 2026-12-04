import {
  GLUCOSE_SLOT_LABEL,
  GlucoseInput,
  glucoseRecordDate,
  judge,
  mealTypeForSlot,
  measuredAtError,
} from '@hc/shared';
import { and, asc, between, eq, isNotNull, isNull, ne, sql } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply } from 'fastify';
import type { z } from 'zod';
import type { Db } from '../../db/client';
import { glucoseReadings, meals } from '../../db/schema';
import { badRequest, conflict, DateRangeQuery, IdParams, notFound, parse } from '../../lib/http';
import { getTargets } from '../settings/service';

/** 삭제된 식사와의 연결은 없는 것으로 보여 준다 */
const selectReading = {
  id: glucoseReadings.id,
  value: glucoseReadings.value,
  slot: glucoseReadings.slot,
  measuredAt: glucoseReadings.measuredAt,
  mealId: sql<
    number | null
  >`case when ${meals.deletedAt} is null then ${glucoseReadings.mealId} end`.mapWith(Number),
  recordDate: glucoseReadings.recordDate,
  memo: glucoseReadings.memo,
  updatedAt: glucoseReadings.updatedAt,
};

export function glucoseRoutes(app: FastifyInstance, db: Db) {
  const baseQuery = () =>
    db
      .select(selectReading)
      .from(glucoseReadings)
      .leftJoin(meals, eq(meals.id, glucoseReadings.mealId));

  /** 입력 검사 + 기록 날짜 계산. 문제가 있으면 응답을 보내고 null */
  async function prepare(
    userId: number,
    timeZone: string,
    body: z.output<typeof GlucoseInput>,
    reply: FastifyReply,
    exceptId?: number,
  ) {
    const err = measuredAtError(body.measuredAt);
    if (err) {
      badRequest(reply, err, 'measuredAt');
      return null;
    }

    let meal: { id: number; recordDate: string } | null = null;
    if (body.mealId) {
      const wantType = mealTypeForSlot(body.slot);
      if (!wantType) {
        badRequest(reply, '식후 시점일 때만 식사를 연결할 수 있어요', 'mealId');
        return null;
      }
      const [row] = await db
        .select({ id: meals.id, recordDate: meals.recordDate, type: meals.type })
        .from(meals)
        .where(and(eq(meals.id, body.mealId), eq(meals.userId, userId), isNull(meals.deletedAt)));
      if (!row || row.type !== wantType) {
        badRequest(reply, '연결할 식사를 찾을 수 없어요', 'mealId');
        return null;
      }
      meal = row;
    }

    const recordDate = glucoseRecordDate(body.measuredAt, timeZone, meal);

    if (body.slot !== 'OTHER' && !body.allowDuplicate) {
      const [dup] = await db
        .select({ id: glucoseReadings.id })
        .from(glucoseReadings)
        .where(
          and(
            eq(glucoseReadings.userId, userId),
            eq(glucoseReadings.recordDate, recordDate),
            eq(glucoseReadings.slot, body.slot),
            isNull(glucoseReadings.deletedAt),
            exceptId ? ne(glucoseReadings.id, exceptId) : undefined,
          ),
        );
      if (dup) {
        conflict(
          reply,
          'DUPLICATE_SLOT',
          `이 날 ${GLUCOSE_SLOT_LABEL[body.slot]} 기록이 이미 있어요. 추가로 저장할까요?`,
          { existingId: dup.id },
        );
        return null;
      }
    }
    return { mealId: meal?.id ?? null, recordDate };
  }

  app.get('/api/glucose', async (req, reply) => {
    const q = parse(DateRangeQuery, req.query, reply);
    if (!q) return;
    const rows = await baseQuery()
      .where(
        and(
          eq(glucoseReadings.userId, req.user!.id),
          between(glucoseReadings.recordDate, q.from, q.to),
          isNull(glucoseReadings.deletedAt),
        ),
      )
      .orderBy(asc(glucoseReadings.measuredAt));
    return { readings: rows };
  });

  app.get('/api/glucose/:id', async (req, reply) => {
    const p = parse(IdParams, req.params, reply);
    if (!p) return;
    const [row] = await baseQuery().where(
      and(
        eq(glucoseReadings.id, p.id),
        eq(glucoseReadings.userId, req.user!.id),
        isNull(glucoseReadings.deletedAt),
      ),
    );
    if (!row) return notFound(reply);
    return { reading: row };
  });

  app.post('/api/glucose', async (req, reply) => {
    const body = parse(GlucoseInput, req.body, reply);
    if (!body) return;
    const user = req.user!;
    const prep = await prepare(user.id, user.timezone, body, reply);
    if (!prep) return;
    const [row] = await db
      .insert(glucoseReadings)
      .values({
        userId: user.id,
        value: body.value,
        slot: body.slot,
        measuredAt: body.measuredAt,
        mealId: prep.mealId,
        recordDate: prep.recordDate,
        memo: body.memo,
      })
      .returning();
    const judgement = judge(row!.value, row!.slot, await getTargets(db, user.id));
    return reply.code(201).send({ reading: row, judgement });
  });

  app.patch('/api/glucose/:id', async (req, reply) => {
    const p = parse(IdParams, req.params, reply);
    if (!p) return;
    const body = parse(GlucoseInput, req.body, reply);
    if (!body) return;
    const user = req.user!;
    const [existing] = await db
      .select({ id: glucoseReadings.id })
      .from(glucoseReadings)
      .where(
        and(
          eq(glucoseReadings.id, p.id),
          eq(glucoseReadings.userId, user.id),
          isNull(glucoseReadings.deletedAt),
        ),
      );
    if (!existing) return notFound(reply);
    const prep = await prepare(user.id, user.timezone, body, reply, p.id);
    if (!prep) return;
    const [row] = await db
      .update(glucoseReadings)
      .set({
        value: body.value,
        slot: body.slot,
        measuredAt: body.measuredAt,
        mealId: prep.mealId,
        recordDate: prep.recordDate,
        memo: body.memo,
      })
      .where(eq(glucoseReadings.id, p.id))
      .returning();
    const judgement = judge(row!.value, row!.slot, await getTargets(db, user.id));
    return { reading: row, judgement };
  });

  app.delete('/api/glucose/:id', async (req, reply) => {
    const p = parse(IdParams, req.params, reply);
    if (!p) return;
    const rows = await db
      .update(glucoseReadings)
      .set({ deletedAt: new Date() })
      .where(
        and(
          eq(glucoseReadings.id, p.id),
          eq(glucoseReadings.userId, req.user!.id),
          isNull(glucoseReadings.deletedAt),
        ),
      )
      .returning({ id: glucoseReadings.id });
    if (rows.length === 0) return notFound(reply);
    return reply.code(204).send();
  });

  app.post('/api/glucose/:id/restore', async (req, reply) => {
    const p = parse(IdParams, req.params, reply);
    if (!p) return;
    const rows = await db
      .update(glucoseReadings)
      .set({ deletedAt: null })
      .where(
        and(
          eq(glucoseReadings.id, p.id),
          eq(glucoseReadings.userId, req.user!.id),
          isNotNull(glucoseReadings.deletedAt),
        ),
      )
      .returning();
    if (rows.length === 0) return notFound(reply);
    return { reading: rows[0] };
  });
}
