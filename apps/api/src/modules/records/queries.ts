import { and, asc, between, eq, isNull, lt, sql } from 'drizzle-orm';
import type { Db } from '../../db/client';
import { glucoseReadings, meals, medicationLogs, medications, memos } from '../../db/schema';

/** 기록 날짜 범위로 네 종류의 기록을 읽는다 (삭제된 것 제외) */
export async function loadRecords(db: Db, userId: number, from: string, to: string) {
  const [readings, mealRows, logs, memoRows] = await Promise.all([
    db
      .select({
        id: glucoseReadings.id,
        value: glucoseReadings.value,
        slot: glucoseReadings.slot,
        measuredAt: glucoseReadings.measuredAt,
        // 삭제된 식사와의 연결은 없는 것으로 본다
        mealId: sql<
          number | null
        >`case when ${meals.deletedAt} is null then ${glucoseReadings.mealId} end`.mapWith(Number),
        recordDate: glucoseReadings.recordDate,
        memo: glucoseReadings.memo,
      })
      .from(glucoseReadings)
      .leftJoin(meals, eq(meals.id, glucoseReadings.mealId))
      .where(
        and(
          eq(glucoseReadings.userId, userId),
          between(glucoseReadings.recordDate, from, to),
          isNull(glucoseReadings.deletedAt),
        ),
      )
      .orderBy(asc(glucoseReadings.measuredAt)),
    db
      .select()
      .from(meals)
      .where(
        and(eq(meals.userId, userId), between(meals.recordDate, from, to), isNull(meals.deletedAt)),
      )
      .orderBy(asc(meals.eatenAt)),
    db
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
          eq(medicationLogs.userId, userId),
          between(medicationLogs.recordDate, from, to),
          isNull(medicationLogs.deletedAt),
        ),
      )
      .orderBy(asc(medicationLogs.takenAt), asc(medicationLogs.id)),
    db
      .select()
      .from(memos)
      .where(
        and(eq(memos.userId, userId), between(memos.recordDate, from, to), isNull(memos.deletedAt)),
      )
      .orderBy(asc(memos.writtenAt)),
  ]);
  return { readings, meals: mealRows, medLogs: logs, memos: memoRows };
}

export const RECORD_TYPES = ['all', 'glucose', 'meal', 'med', 'memo'] as const;
export type RecordType = (typeof RECORD_TYPES)[number];

/** from보다 이전 기록이 하나라도 있는지 (기록 목록 '더 불러오기') */
export async function hasOlder(db: Db, userId: number, from: string, type: RecordType) {
  const checks: Promise<unknown[]>[] = [];
  if (type === 'all' || type === 'glucose') {
    checks.push(
      db
        .select({ id: glucoseReadings.id })
        .from(glucoseReadings)
        .where(
          and(
            eq(glucoseReadings.userId, userId),
            lt(glucoseReadings.recordDate, from),
            isNull(glucoseReadings.deletedAt),
          ),
        )
        .limit(1),
    );
  }
  if (type === 'all' || type === 'meal') {
    checks.push(
      db
        .select({ id: meals.id })
        .from(meals)
        .where(and(eq(meals.userId, userId), lt(meals.recordDate, from), isNull(meals.deletedAt)))
        .limit(1),
    );
  }
  if (type === 'all' || type === 'med') {
    checks.push(
      db
        .select({ id: medicationLogs.id })
        .from(medicationLogs)
        .where(
          and(
            eq(medicationLogs.userId, userId),
            lt(medicationLogs.recordDate, from),
            isNull(medicationLogs.deletedAt),
          ),
        )
        .limit(1),
    );
  }
  if (type === 'all' || type === 'memo') {
    checks.push(
      db
        .select({ id: memos.id })
        .from(memos)
        .where(and(eq(memos.userId, userId), lt(memos.recordDate, from), isNull(memos.deletedAt)))
        .limit(1),
    );
  }
  const results = await Promise.all(checks);
  return results.some((r) => r.length > 0);
}
