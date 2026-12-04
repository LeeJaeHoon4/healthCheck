import { dayPlan, localDate, toMinutes } from '@hc/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Db } from '../../db/client';
import { DateRangeQuery, DateStr, parse } from '../../lib/http';
import { getSettings } from '../settings/service';
import { hasOlder, loadRecords, RECORD_TYPES } from './queries';

const TodayQuery = z.object({ date: DateStr.optional() });
const RecordsQuery = z.intersection(
  DateRangeQuery,
  z.object({ type: z.enum(RECORD_TYPES).default('all') }),
);

export function recordRoutes(app: FastifyInstance, db: Db) {
  /** SCR-01 홈: 그날의 기록과 기본 항목 8개 상태를 한 번에 */
  app.get('/api/today', async (req, reply) => {
    const q = parse(TodayQuery, req.query, reply);
    if (!q) return;
    const user = req.user!;
    const now = new Date();
    const date = q.date ?? localDate(now, user.timezone);
    const [data, s] = await Promise.all([
      loadRecords(db, user.id, date, date),
      getSettings(db, user.id),
    ]);

    const dinner = data.meals.find((m) => m.type === 'DINNER');
    const plan = dayPlan({
      date,
      now,
      timeZone: user.timezone,
      times: {
        fasting: toMinutes(s.alarmFastingAt),
        lunchMenu: toMinutes(s.alarmLunchMenuAt),
        lunchPost: toMinutes(s.alarmLunchPostAt),
        dinnerMed: toMinutes(s.alarmDinnerMedAt),
      },
      records: {
        fasting: data.readings.some((r) => r.slot === 'FASTING'),
        morningMed: data.medLogs.some((l) => l.slot === 'MORNING'),
        breakfast: data.meals.some((m) => m.type === 'BREAKFAST'),
        lunch: data.meals.some((m) => m.type === 'LUNCH'),
        lunchPost: data.readings.some((r) => r.slot === 'LUNCH_POST'),
        eveningMed: data.medLogs.some((l) => l.slot === 'EVENING'),
        dinner: dinner ? { skipped: dinner.skipped, eatenAt: dinner.eatenAt } : null,
        dinnerPost: data.readings.some((r) => r.slot === 'DINNER_POST'),
      },
    });
    return {
      date,
      plan,
      targets: {
        fasting: s.targetFasting,
        post: s.targetPost,
        tolerance: s.tolerance,
        hypo: s.hypoThreshold,
      },
      ...data,
    };
  });

  /** SCR-05 기록 목록: 기간(보통 7일)과 종류로 */
  app.get('/api/records', async (req, reply) => {
    const q = parse(RecordsQuery, req.query, reply);
    if (!q) return;
    const user = req.user!;
    const [data, more] = await Promise.all([
      loadRecords(db, user.id, q.from, q.to),
      hasOlder(db, user.id, q.from, q.type),
    ]);
    return {
      from: q.from,
      to: q.to,
      readings: q.type === 'all' || q.type === 'glucose' ? data.readings : [],
      meals: q.type === 'all' || q.type === 'meal' ? data.meals : [],
      medLogs: q.type === 'all' || q.type === 'med' ? data.medLogs : [],
      memos: q.type === 'all' || q.type === 'memo' ? data.memos : [],
      hasMore: more,
    };
  });
}
