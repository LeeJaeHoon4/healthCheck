import { eq, inArray } from 'drizzle-orm';
import * as webpush from 'web-push';
import type { Db } from '../../db/client';
import { pushSubscriptions } from '../../db/schema';

export interface PushPayload {
  title: string;
  body: string;
  /** 알림을 누르면 열 앱 주소 */
  url: string;
  tag: string;
}

export interface Vapid {
  publicKey: string;
  privateKey: string;
  subject: string;
}

/** 실제 발송 함수. 테스트에서는 가짜로 바꾼다 */
export type SendFn = (
  sub: { endpoint: string; p256dh: string; auth: string },
  payload: string,
) => Promise<void>;

export function webPushSender(vapid: Vapid): SendFn {
  webpush.setVapidDetails(vapid.subject, vapid.publicKey, vapid.privateKey);
  return async (sub, payload) => {
    await webpush.sendNotification(
      { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
      payload,
      { TTL: 60 * 30, urgency: 'high' },
    );
  };
}

export interface PushResult {
  sent: number;
  failed: number;
  removed: number;
}

/** 사용자의 모든 기기로 보낸다. 만료된 구독(404·410)은 지운다 */
export async function sendToUser(
  db: Db,
  send: SendFn,
  userId: number,
  payload: PushPayload,
  log?: { warn: (o: object, m: string) => void },
): Promise<PushResult> {
  const subs = await db
    .select()
    .from(pushSubscriptions)
    .where(eq(pushSubscriptions.userId, userId));
  const result: PushResult = { sent: 0, failed: 0, removed: 0 };
  const gone: number[] = [];
  const body = JSON.stringify(payload);
  await Promise.all(
    subs.map(async (s) => {
      try {
        await send(s, body);
        result.sent++;
      } catch (e) {
        const status = (e as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) {
          gone.push(s.id);
          result.removed++;
        } else {
          result.failed++;
          log?.warn({ status, userId }, '푸시 발송 실패');
        }
      }
    }),
  );
  if (gone.length) await db.delete(pushSubscriptions).where(inArray(pushSubscriptions.id, gone));
  return result;
}
