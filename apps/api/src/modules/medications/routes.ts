import {
  futureError,
  localDate,
  MEDICATION_SLOT_LABEL,
  MEDICATION_SLOTS,
  MedicationInput,
  MedicationLogInput,
} from '@hc/shared';
import { and, asc, between, eq, inArray, isNotNull, isNull } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import type { Db } from '../../db/client';
import { medicationLogs, medications } from '../../db/schema';
import {
  badRequest,
  conflict,
  DateRangeQuery,
  DateStr,
  IdParams,
  isUniqueViolation,
  notFound,
  parse,
} from '../../lib/http';

const GroupParams = z.object({ date: DateStr, slot: z.enum(MEDICATION_SLOTS) });
const RestoreBody = z.object({ ids: z.array(z.number().int().positive()).min(1).max(50) });

const dupMessage = (slot: (typeof MEDICATION_SLOTS)[number]) =>
  `이 날 ${MEDICATION_SLOT_LABEL[slot]} 약은 이미 기록했어요`;

export function medicationRoutes(app: FastifyInstance, db: Db) {
  // ---------- 약 목록 ----------
  app.get('/api/medications', async (req) => {
    const rows = await db
      .select()
      .from(medications)
      .where(and(eq(medications.userId, req.user!.id), eq(medications.active, true)))
      .orderBy(asc(medications.id));
    return { medications: rows };
  });

  app.post('/api/medications', async (req, reply) => {
    const body = parse(MedicationInput, req.body, reply);
    if (!body) return;
    const [row] = await db
      .insert(medications)
      .values({
        userId: req.user!.id,
        ...body,
        defaultDose: body.defaultDose ?? null,
      })
      .returning();
    return reply.code(201).send({ medication: row });
  });

  app.patch('/api/medications/:id', async (req, reply) => {
    const p = parse(IdParams, req.params, reply);
    if (!p) return;
    const body = parse(MedicationInput, req.body, reply);
    if (!body) return;
    const rows = await db
      .update(medications)
      .set({ ...body, defaultDose: body.defaultDose ?? null })
      .where(
        and(
          eq(medications.id, p.id),
          eq(medications.userId, req.user!.id),
          eq(medications.active, true),
        ),
      )
      .returning();
    if (rows.length === 0) return notFound(reply);
    return { medication: rows[0] };
  });

  /** 목록에서만 숨긴다. 지난 투여 기록은 그대로 */
  app.delete('/api/medications/:id', async (req, reply) => {
    const p = parse(IdParams, req.params, reply);
    if (!p) return;
    const rows = await db
      .update(medications)
      .set({ active: false })
      .where(and(eq(medications.id, p.id), eq(medications.userId, req.user!.id)))
      .returning({ id: medications.id });
    if (rows.length === 0) return notFound(reply);
    return reply.code(204).send();
  });

  // ---------- 투여 기록 (같은 날·같은 구분을 한 묶음으로 다룬다) ----------

  const groupWhere = (userId: number, date: string, slot: 'MORNING' | 'EVENING') =>
    and(
      eq(medicationLogs.userId, userId),
      eq(medicationLogs.recordDate, date),
      eq(medicationLogs.slot, slot),
      isNull(medicationLogs.deletedAt),
    );

  /** 체크한 약이 내 약인지, 인슐린 용량이 있는지 확인. 문제가 있으면 응답하고 null */
  async function checkItems(
    userId: number,
    items: z.output<typeof MedicationLogInput>['items'],
    reply: FastifyReply,
  ) {
    const ids = [...new Set(items.map((i) => i.medicationId))];
    if (ids.length !== items.length) {
      badRequest(reply, '같은 약이 두 번 들어 있어요', 'items');
      return null;
    }
    const meds = await db
      .select()
      .from(medications)
      .where(and(eq(medications.userId, userId), inArray(medications.id, ids)));
    if (meds.length !== ids.length) {
      badRequest(reply, '약을 찾을 수 없어요', 'items');
      return null;
    }
    const byId = new Map(meds.map((m) => [m.id, m]));
    for (const item of items) {
      const med = byId.get(item.medicationId)!;
      if (med.kind === 'INSULIN' && item.dose == null) {
        badRequest(reply, `${med.name} 용량을 입력해 주세요`, 'items');
        return null;
      }
    }
    return items.map((i) => ({
      medicationId: i.medicationId,
      dose: byId.get(i.medicationId)!.kind === 'INSULIN' ? (i.dose ?? null) : null,
    }));
  }

  app.get('/api/medication-logs', async (req, reply) => {
    const q = parse(DateRangeQuery, req.query, reply);
    if (!q) return;
    const rows = await db
      .select({
        id: medicationLogs.id,
        medicationId: medicationLogs.medicationId,
        name: medications.name,
        kind: medications.kind,
        slot: medicationLogs.slot,
        takenAt: medicationLogs.takenAt,
        dose: medicationLogs.dose,
        recordDate: medicationLogs.recordDate,
        memo: medicationLogs.memo,
      })
      .from(medicationLogs)
      .innerJoin(medications, eq(medications.id, medicationLogs.medicationId))
      .where(
        and(
          eq(medicationLogs.userId, req.user!.id),
          between(medicationLogs.recordDate, q.from, q.to),
          isNull(medicationLogs.deletedAt),
        ),
      )
      .orderBy(asc(medicationLogs.takenAt), asc(medicationLogs.id));
    return { logs: rows };
  });

  app.post('/api/medication-logs', async (req, reply) => {
    const body = parse(MedicationLogInput, req.body, reply);
    if (!body) return;
    const user = req.user!;
    const err = futureError(body.takenAt);
    if (err) return badRequest(reply, err, 'takenAt');
    const items = await checkItems(user.id, body.items, reply);
    if (!items) return;

    const recordDate = localDate(body.takenAt, user.timezone);
    const [dup] = await db
      .select({ id: medicationLogs.id })
      .from(medicationLogs)
      .where(groupWhere(user.id, recordDate, body.slot))
      .limit(1);
    if (dup) {
      return conflict(reply, 'DUPLICATE_MED_SLOT', dupMessage(body.slot), {
        recordDate,
        slot: body.slot,
      });
    }

    try {
      const rows = await db
        .insert(medicationLogs)
        .values(
          items.map((i) => ({
            userId: user.id,
            medicationId: i.medicationId,
            slot: body.slot,
            takenAt: body.takenAt,
            dose: i.dose,
            recordDate,
            memo: body.memo,
          })),
        )
        .returning();
      return reply.code(201).send({ logs: rows, recordDate, slot: body.slot });
    } catch (e) {
      if (isUniqueViolation(e)) return conflict(reply, 'DUPLICATE_MED_SLOT', dupMessage(body.slot));
      throw e;
    }
  });

  /** 수정 모드(SCR-12): 체크를 뺀 약은 삭제, 남은 약은 고치고, 새로 체크한 약은 추가 */
  app.put('/api/medication-logs/group/:date/:slot', async (req, reply) => {
    const g = parse(GroupParams, req.params, reply);
    if (!g) return;
    const body = parse(MedicationLogInput, req.body, reply);
    if (!body) return;
    const user = req.user!;
    const err = futureError(body.takenAt);
    if (err) return badRequest(reply, err, 'takenAt');
    const items = await checkItems(user.id, body.items, reply);
    if (!items) return;

    const existing = await db
      .select()
      .from(medicationLogs)
      .where(groupWhere(user.id, g.date, g.slot));
    if (existing.length === 0) return notFound(reply);

    const recordDate = localDate(body.takenAt, user.timezone);
    if (recordDate !== g.date || body.slot !== g.slot) {
      const [other] = await db
        .select({ id: medicationLogs.id })
        .from(medicationLogs)
        .where(groupWhere(user.id, recordDate, body.slot))
        .limit(1);
      if (other) return conflict(reply, 'DUPLICATE_MED_SLOT', dupMessage(body.slot));
    }

    try {
      const logs = await db.transaction(async (tx) => {
        const keep = new Map(items.map((i) => [i.medicationId, i]));
        const removed = existing.filter((r) => !keep.has(r.medicationId)).map((r) => r.id);
        if (removed.length) {
          await tx
            .update(medicationLogs)
            .set({ deletedAt: new Date() })
            .where(inArray(medicationLogs.id, removed));
        }
        const values = {
          slot: body.slot,
          takenAt: body.takenAt,
          recordDate,
          memo: body.memo,
        };
        for (const r of existing) {
          const it = keep.get(r.medicationId);
          if (!it) continue;
          await tx
            .update(medicationLogs)
            .set({ ...values, dose: it.dose })
            .where(eq(medicationLogs.id, r.id));
          keep.delete(r.medicationId);
        }
        if (keep.size) {
          await tx.insert(medicationLogs).values(
            [...keep.values()].map((i) => ({
              userId: user.id,
              medicationId: i.medicationId,
              dose: i.dose,
              ...values,
            })),
          );
        }
        return tx
          .select()
          .from(medicationLogs)
          .where(groupWhere(user.id, recordDate, body.slot));
      });
      return { logs, recordDate, slot: body.slot };
    } catch (e) {
      if (isUniqueViolation(e)) return conflict(reply, 'DUPLICATE_MED_SLOT', dupMessage(body.slot));
      throw e;
    }
  });

  app.delete('/api/medication-logs/group/:date/:slot', async (req, reply) => {
    const g = parse(GroupParams, req.params, reply);
    if (!g) return;
    const rows = await db
      .update(medicationLogs)
      .set({ deletedAt: new Date() })
      .where(groupWhere(req.user!.id, g.date, g.slot))
      .returning({ id: medicationLogs.id });
    if (rows.length === 0) return notFound(reply);
    return { ids: rows.map((r) => r.id) };
  });

  app.post('/api/medication-logs/restore', async (req, reply) => {
    const body = parse(RestoreBody, req.body, reply);
    if (!body) return;
    try {
      const rows = await db
        .update(medicationLogs)
        .set({ deletedAt: null })
        .where(
          and(
            eq(medicationLogs.userId, req.user!.id),
            inArray(medicationLogs.id, body.ids),
            isNotNull(medicationLogs.deletedAt),
          ),
        )
        .returning();
      if (rows.length === 0) return notFound(reply);
      return { logs: rows };
    } catch (e) {
      if (isUniqueViolation(e)) {
        return conflict(
          reply,
          'DUPLICATE_MED_SLOT',
          '같은 약이 새로 기록돼 있어서 되돌릴 수 없어요',
        );
      }
      throw e;
    }
  });
}
