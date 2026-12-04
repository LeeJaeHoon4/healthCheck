import type { FastifyInstance } from 'fastify';
import type { Db } from '../../db/client';
import { getSettings } from './service';

/** M2에서는 읽기만. 수정(PUT)은 M4 설정 화면에서 */
export function settingsRoutes(app: FastifyInstance, db: Db) {
  app.get('/api/settings', async (req) => {
    const s = await getSettings(db, req.user!.id);
    return {
      settings: {
        targetFasting: s.targetFasting,
        targetPost: s.targetPost,
        tolerance: s.tolerance,
        hypoThreshold: s.hypoThreshold,
        alarmFastingAt: s.alarmFastingAt,
        alarmFastingOn: s.alarmFastingOn,
        alarmLunchMenuAt: s.alarmLunchMenuAt,
        alarmLunchMenuOn: s.alarmLunchMenuOn,
        alarmLunchPostAt: s.alarmLunchPostAt,
        alarmLunchPostOn: s.alarmLunchPostOn,
        alarmDinnerPostOn: s.alarmDinnerPostOn,
        alarmDinnerMedAt: s.alarmDinnerMedAt,
        alarmDinnerMedOn: s.alarmDinnerMedOn,
      },
    };
  });
}
