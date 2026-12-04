/**
 * 알림 스케줄러 (기능정의서 '알림 규칙', 개발 계획 '알림 스케줄러').
 * 1분마다:
 *  1) 고정 시각 알림(09:30·11:30·13:30·21:00)이 시각에 이르면 그날 예약을 만든다 (하루 한 종류 한 번)
 *  2) 보낼 시각이 지난 예약을 FOR UPDATE SKIP LOCKED로 잡아, 보내기 직전에 기록을 다시 확인하고 보낸다
 *  3) 30분보다 오래된 예약은 보내지 않고 건너뛴다(서버가 잠시 멈췄던 경우)
 */
import {
  localDate,
  localMinutes,
  type NotificationKind,
  toMinutes,
  zonedInstant,
} from '@hc/shared';
import { and, eq, lte, sql } from 'drizzle-orm';
import type { Db } from '../db/client';
import {
  medications,
  pushSubscriptions,
  scheduledNotifications,
  settings,
  users,
} from '../db/schema';
import { loadRecords } from '../modules/records/queries';
import { type PushPayload, type SendFn, sendToUser } from '../modules/push/service';

export const STALE_MS = 30 * 60 * 1000;

type Logger = {
  info: (o: object, m: string) => void;
  warn: (o: object, m: string) => void;
  error: (o: object, m: string) => void;
};

type FixedKind = Exclude<NotificationKind, 'DINNER_POST'>;

/** 1) 고정 시각 알림 예약 만들기 */
export async function scheduleFixed(db: Db, now: Date) {
  const rows = await db
    .select({ user: users, s: settings })
    .from(users)
    .innerJoin(settings, eq(settings.userId, users.id))
    // 알림 받을 기기가 있는 사용자만
    .where(
      and(
        eq(users.active, true),
        sql`exists (select 1 from ${pushSubscriptions} where ${pushSubscriptions.userId} = ${users.id})`,
      ),
    );

  let created = 0;
  for (const { user, s } of rows) {
    const tz = user.timezone;
    const date = localDate(now, tz);
    const nowMin = localMinutes(now, tz);
    const fixed: [FixedKind, boolean, string][] = [
      ['FASTING_MORNING', s.alarmFastingOn, s.alarmFastingAt],
      ['LUNCH_MENU', s.alarmLunchMenuOn, s.alarmLunchMenuAt],
      ['LUNCH_POST', s.alarmLunchPostOn, s.alarmLunchPostAt],
      ['DINNER_MED_MISSING', s.alarmDinnerMedOn, s.alarmDinnerMedAt],
    ];
    for (const [kind, on, at] of fixed) {
      const min = toMinutes(at);
      if (!on || nowMin < min || nowMin > min + 30) continue;
      const res = await db
        .insert(scheduledNotifications)
        .values({
          userId: user.id,
          kind,
          localDate: date,
          sendAt: zonedInstant(date, min, tz),
          status: 'PENDING',
        })
        .onConflictDoNothing()
        .returning({ id: scheduledNotifications.id });
      created += res.length;
    }
  }
  return created;
}

/** 보내기 직전 확인: 보낼 내용, 또는 보내지 않을 이유 */
export async function decide(
  db: Db,
  n: typeof scheduledNotifications.$inferSelect,
): Promise<PushPayload | null> {
  const [s] = await db.select().from(settings).where(eq(settings.userId, n.userId));
  const r = await loadRecords(db, n.userId, n.localDate, n.localDate);
  const reading = (slot: string) => r.readings.some((x) => x.slot === slot);
  const meal = (type: string) => r.meals.find((m) => m.type === type);
  const tag = `${n.kind}-${n.localDate}`;

  switch (n.kind) {
    case 'FASTING_MORNING': {
      if (!s?.alarmFastingOn) return null;
      const done =
        reading('FASTING') && r.medLogs.some((l) => l.slot === 'MORNING') && !!meal('BREAKFAST');
      if (done) return null;
      return {
        title: '공복 혈당 잴 시간이에요',
        body: '공복 혈당 → 아침 약 → 아침 메뉴를 기록해 주세요',
        url: '/flow/morning',
        tag,
      };
    }
    case 'LUNCH_MENU':
      if (!s?.alarmLunchMenuOn || meal('LUNCH')) return null;
      return {
        title: '점심 메뉴를 기록해 주세요',
        body: '무엇을 드셨나요?',
        url: '/new/meal?type=LUNCH',
        tag,
      };
    case 'LUNCH_POST': {
      if (!s?.alarmLunchPostOn || reading('LUNCH_POST')) return null;
      const lunch = meal('LUNCH');
      return {
        title: '점심 식후 2시간 혈당',
        body: '점심 식후 혈당을 재고 기록해 주세요',
        url: `/new/glucose?slot=LUNCH_POST${lunch ? `&meal=${lunch.id}` : ''}`,
        tag,
      };
    }
    case 'DINNER_POST': {
      if (!s?.alarmDinnerPostOn || !n.refId) return null;
      const dinner = r.meals.find((m) => m.id === n.refId);
      // 저녁이 지워졌거나 안 먹음, 또는 이미 저녁 식후를 기록함
      if (!dinner || dinner.skipped || reading('DINNER_POST')) return null;
      return {
        title: '저녁 식후 2시간 혈당',
        body: '저녁 식후 혈당을 재고 기록해 주세요',
        url: `/new/glucose?slot=DINNER_POST&meal=${dinner.id}`,
        tag,
      };
    }
    case 'DINNER_MED_MISSING': {
      if (!s?.alarmDinnerMedOn || r.medLogs.some((l) => l.slot === 'EVENING')) return null;
      const [evening] = await db
        .select({ id: medications.id })
        .from(medications)
        .where(
          and(
            eq(medications.userId, n.userId),
            eq(medications.active, true),
            eq(medications.evening, true),
          ),
        )
        .limit(1);
      if (!evening) return null; // 저녁에 먹는 약이 없음
      return {
        title: '저녁 약·인슐린을 기록하지 않았어요',
        body: '드셨다면 기록해 주세요',
        url: '/new/meds?slot=EVENING',
        tag,
      };
    }
  }
}

/** 2·3) 보낼 시각이 지난 예약 보내기 */
export async function sendDue(db: Db, send: SendFn, now: Date, log?: Logger) {
  const summary = { sent: 0, canceled: 0, skipped: 0, failed: 0 };
  await db.transaction(async (tx) => {
    const due = await tx
      .select()
      .from(scheduledNotifications)
      .where(
        and(eq(scheduledNotifications.status, 'PENDING'), lte(scheduledNotifications.sendAt, now)),
      )
      .orderBy(scheduledNotifications.sendAt)
      .limit(100)
      .for('update', { skipLocked: true });

    for (const n of due) {
      const set = (status: 'SENT' | 'CANCELED' | 'FAILED') =>
        tx
          .update(scheduledNotifications)
          .set({ status, sentAt: status === 'SENT' ? now : null })
          .where(eq(scheduledNotifications.id, n.id));

      if (now.getTime() - n.sendAt.getTime() > STALE_MS) {
        await set('CANCELED');
        summary.skipped++;
        continue;
      }
      const payload = await decide(tx as unknown as Db, n);
      if (!payload) {
        await set('CANCELED');
        summary.canceled++;
        continue;
      }
      const r = await sendToUser(tx as unknown as Db, send, n.userId, payload, log);
      if (r.sent > 0) {
        await set('SENT');
        summary.sent++;
      } else {
        await set('FAILED');
        summary.failed++;
      }
    }
  });
  return summary;
}

/** 마지막으로 스케줄러가 한 바퀴 돈 시각 (/healthz에서 멈춤 감지) */
export const notifierHeartbeat = { lastRunAt: null as Date | null };

export function startNotifier(db: Db, send: SendFn, log: Logger, intervalMs = 60_000) {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const now = new Date();
      await scheduleFixed(db, now);
      const r = await sendDue(db, send, now, log);
      if (r.sent || r.failed) log.info(r, '알림 발송');
      notifierHeartbeat.lastRunAt = new Date();
    } catch (err) {
      log.error({ err }, '알림 스케줄러 오류');
    } finally {
      running = false;
    }
  };
  const timer = setInterval(() => void tick(), intervalMs);
  void tick();
  return () => clearInterval(timer);
}
