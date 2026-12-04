import { and, eq, isNull } from 'drizzle-orm';
import type { Db } from '../../db/client';
import { glucoseReadings, scheduledNotifications } from '../../db/schema';

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
type DbOrTx = Db | Tx;

export const POST_MEAL_MS = 2 * 60 * 60 * 1000;

interface MealRow {
  id: number;
  userId: number;
  type: string;
  eatenAt: Date;
  skipped: boolean;
  recordDate: string;
  deletedAt: Date | null;
}

export interface DinnerPostResult {
  /** 예약한 알림 시각. 예약하지 않았으면 null */
  notifyAt: Date | null;
  /** 식후 2시간이 이미 지나서 '지금 기록할까요?'를 물어야 하는지 */
  askPostNow: boolean;
}

/**
 * 저녁 식사 저장·수정·삭제·되돌리기 후 '저녁 식후' 알림 예약을 맞춘다 (기능정의서 SCR-04·12).
 * - 이 식사에 걸린 대기 중 알림을 먼저 취소하고
 * - 저녁이고, 안 먹음이 아니고, 삭제되지 않았고, 식사+2시간이 미래면 다시 예약한다
 */
export async function syncDinnerPost(
  db: DbOrTx,
  meal: MealRow,
  now: Date,
): Promise<DinnerPostResult> {
  await db
    .update(scheduledNotifications)
    .set({ status: 'CANCELED' })
    .where(
      and(
        eq(scheduledNotifications.userId, meal.userId),
        eq(scheduledNotifications.kind, 'DINNER_POST'),
        eq(scheduledNotifications.refId, meal.id),
        eq(scheduledNotifications.status, 'PENDING'),
      ),
    );

  if (meal.type !== 'DINNER' || meal.skipped || meal.deletedAt) {
    return { notifyAt: null, askPostNow: false };
  }

  const sendAt = new Date(meal.eatenAt.getTime() + POST_MEAL_MS);
  if (sendAt.getTime() <= now.getTime()) {
    const [already] = await db
      .select({ id: glucoseReadings.id })
      .from(glucoseReadings)
      .where(
        and(
          eq(glucoseReadings.userId, meal.userId),
          eq(glucoseReadings.mealId, meal.id),
          isNull(glucoseReadings.deletedAt),
        ),
      )
      .limit(1);
    return { notifyAt: null, askPostNow: !already };
  }

  await db
    .insert(scheduledNotifications)
    .values({
      userId: meal.userId,
      kind: 'DINNER_POST',
      localDate: meal.recordDate,
      sendAt,
      refId: meal.id,
      status: 'PENDING',
    })
    .onConflictDoUpdate({
      target: [
        scheduledNotifications.userId,
        scheduledNotifications.kind,
        scheduledNotifications.localDate,
      ],
      set: { sendAt, refId: meal.id, status: 'PENDING', sentAt: null },
    });
  return { notifyAt: sendAt, askPostNow: false };
}
