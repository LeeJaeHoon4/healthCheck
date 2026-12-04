import { buildReport, localDate, toMinutes } from '@hc/shared';
import { and, desc, eq, lte } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { Db } from '../../db/client';
import { medications, visits } from '../../db/schema';
import { DateRangeQuery, parse } from '../../lib/http';
import { loadRecords } from '../records/queries';
import { getSettings } from '../settings/service';

/** SCR-06 진료용 리포트 */
export function reportRoutes(app: FastifyInstance, db: Db) {
  app.get('/api/report', async (req, reply) => {
    const q = parse(DateRangeQuery, req.query, reply);
    if (!q) return;
    const user = req.user!;
    const now = new Date();
    const [data, s, meds, lastVisit] = await Promise.all([
      loadRecords(db, user.id, q.from, q.to),
      getSettings(db, user.id),
      db
        .select({ id: medications.id, morning: medications.morning, evening: medications.evening })
        .from(medications)
        .where(and(eq(medications.userId, user.id), eq(medications.active, true))),
      db
        .select({ visitDate: visits.visitDate })
        .from(visits)
        .where(
          and(eq(visits.userId, user.id), lte(visits.visitDate, localDate(now, user.timezone))),
        )
        .orderBy(desc(visits.visitDate))
        .limit(1),
    ]);
    const targets = {
      fasting: s.targetFasting,
      post: s.targetPost,
      tolerance: s.tolerance,
      hypo: s.hypoThreshold,
    };
    const report = buildReport({
      from: q.from,
      to: q.to,
      now,
      timeZone: user.timezone,
      targets,
      times: {
        fasting: toMinutes(s.alarmFastingAt),
        lunchPost: toMinutes(s.alarmLunchPostAt),
        dinnerMed: toMinutes(s.alarmDinnerMedAt),
      },
      readings: data.readings,
      meals: data.meals,
      medLogs: data.medLogs,
      medications: meds,
    });
    return { report, targets, lastVisit: lastVisit[0]?.visitDate ?? null };
  });

  /** 리포트 기간 기본값(지난 진료 이후)에 쓰는 마지막 진료일 */
  app.get('/api/report/last-visit', async (req) => {
    const user = req.user!;
    const [row] = await db
      .select({ visitDate: visits.visitDate })
      .from(visits)
      .where(
        and(
          eq(visits.userId, user.id),
          lte(visits.visitDate, localDate(new Date(), user.timezone)),
        ),
      )
      .orderBy(desc(visits.visitDate))
      .limit(1);
    return { lastVisit: row?.visitDate ?? null };
  });
}
