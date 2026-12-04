import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Db } from '../../db/client';
import { pushSubscriptions } from '../../db/schema';
import { and, eq } from 'drizzle-orm';
import { parse } from '../../lib/http';
import { blockDemo, type DemoConfig } from '../demo/service';
import { type SendFn, sendToUser } from './service';

const SubscriptionBody = z.object({
  endpoint: z.string().url().max(2000),
  keys: z.object({ p256dh: z.string().min(1).max(200), auth: z.string().min(1).max(100) }),
});
const EndpointBody = z.object({ endpoint: z.string().max(2000) });

/** 웹 푸시 구독 (SCR-09, SCR-07) */
export function pushRoutes(
  app: FastifyInstance,
  db: Db,
  push: { publicKey: string | null; send: SendFn | null },
  demo?: DemoConfig | null,
) {
  // 체험 계정은 아무나 쓰므로 모르는 사람 기기로 알림이 가지 않게 막는다
  const noDemo = blockDemo(demo, '체험 계정은 알림을 받을 수 없어요');
  app.get('/api/push/public-key', async () => ({ publicKey: push.publicKey }));

  /** 같은 기기(endpoint)는 한 행. 다른 계정으로 로그인하면 그 계정으로 옮긴다 */
  app.post('/api/push/subscriptions', { preHandler: noDemo }, async (req, reply) => {
    const body = parse(SubscriptionBody, req.body, reply);
    if (!body) return;
    await db
      .insert(pushSubscriptions)
      .values({
        userId: req.user!.id,
        endpoint: body.endpoint,
        p256dh: body.keys.p256dh,
        auth: body.keys.auth,
      })
      .onConflictDoUpdate({
        target: pushSubscriptions.endpoint,
        set: { userId: req.user!.id, p256dh: body.keys.p256dh, auth: body.keys.auth },
      });
    return reply.code(204).send();
  });

  app.delete('/api/push/subscriptions', async (req, reply) => {
    const body = parse(EndpointBody, req.body, reply);
    if (!body) return;
    await db
      .delete(pushSubscriptions)
      .where(
        and(
          eq(pushSubscriptions.userId, req.user!.id),
          eq(pushSubscriptions.endpoint, body.endpoint),
        ),
      );
    return reply.code(204).send();
  });

  app.post('/api/push/test', { preHandler: noDemo }, async (req, reply) => {
    if (!push.send) {
      return reply
        .code(503)
        .send({ code: 'PUSH_DISABLED', message: '서버에 알림 키(VAPID)가 설정되지 않았어요' });
    }
    const r = await sendToUser(db, push.send, req.user!.id, {
      title: '알림 시험',
      body: '이 알림이 보이면 설정이 끝난 거예요',
      url: '/',
      tag: 'test',
    });
    if (r.sent === 0) {
      return reply.code(409).send({
        code: 'NO_DEVICE',
        message: '알림을 받을 기기가 없어요. 알림 허용을 다시 해 주세요',
      });
    }
    return r;
  });
}
