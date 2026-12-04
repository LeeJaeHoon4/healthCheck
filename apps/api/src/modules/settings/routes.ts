import { SettingsInput } from '@hc/shared';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { Db } from '../../db/client';
import { settings } from '../../db/schema';
import { parse } from '../../lib/http';
import { getSettings } from './service';

const hm = (t: string) => t.slice(0, 5);

function view(s: Awaited<ReturnType<typeof getSettings>>) {
  return {
    targetFasting: s.targetFasting,
    targetPost: s.targetPost,
    tolerance: s.tolerance,
    hypoThreshold: s.hypoThreshold,
    alarmFastingAt: hm(s.alarmFastingAt),
    alarmFastingOn: s.alarmFastingOn,
    alarmLunchMenuAt: hm(s.alarmLunchMenuAt),
    alarmLunchMenuOn: s.alarmLunchMenuOn,
    alarmLunchPostAt: hm(s.alarmLunchPostAt),
    alarmLunchPostOn: s.alarmLunchPostOn,
    alarmDinnerPostOn: s.alarmDinnerPostOn,
    alarmDinnerMedAt: hm(s.alarmDinnerMedAt),
    alarmDinnerMedOn: s.alarmDinnerMedOn,
  };
}

/** SCR-07 목표값·알림 설정. 바꾸면 바로 저장(화면에 저장 버튼 없음) */
export function settingsRoutes(app: FastifyInstance, db: Db) {
  app.get('/api/settings', async (req) => ({
    settings: view(await getSettings(db, req.user!.id)),
  }));

  app.put('/api/settings', async (req, reply) => {
    const body = parse(SettingsInput, req.body, reply);
    if (!body) return;
    await getSettings(db, req.user!.id); // 행이 없으면 만든다
    const [row] = await db
      .update(settings)
      .set(body)
      .where(eq(settings.userId, req.user!.id))
      .returning();
    return { settings: view(row!) };
  });
}
