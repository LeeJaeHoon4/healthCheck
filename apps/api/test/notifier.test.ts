/**
 * 알림 스케줄러 통합 테스트: 시각을 고정하고 가짜 발송 함수로 확인 (DATABASE_URL이 없으면 건너뜀)
 */
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { pushSubscriptions, scheduledNotifications, users } from '../src/db/schema';
import { scheduleFixed, sendDue } from '../src/jobs/notifier';
import type { SendFn } from '../src/modules/push/service';
import { setupTestApp, url } from './helpers';

const kst = (s: string) => new Date(`${s}+09:00`);

describe.skipIf(!url)('알림 스케줄러', () => {
  let t: Awaited<ReturnType<typeof setupTestApp>>;
  let cookie: string;
  let userId: number;
  let sent: { endpoint: string; payload: { url: string; title: string } }[];
  let fail410 = false;

  const send: SendFn = async (sub, payload) => {
    if (fail410) throw Object.assign(new Error('gone'), { statusCode: 410 });
    sent.push({ endpoint: sub.endpoint, payload: JSON.parse(payload) });
  };

  beforeAll(async () => {
    t = await setupTestApp();
  });
  beforeEach(async () => {
    await t.reset();
    sent = [];
    fail410 = false;
    cookie = await t.userWithCookie('me');
    userId = (await t.db.select().from(users).where(eq(users.loginId, 'me')))[0]!.id;
    await t.app.inject({
      method: 'POST',
      url: '/api/push/subscriptions',
      headers: { cookie },
      payload: {
        endpoint: 'https://push.example.com/abc',
        keys: { p256dh: 'p', auth: 'a' },
      },
    });
  });
  afterAll(async () => {
    await t?.close();
  });

  const rows = () =>
    t.db.select().from(scheduledNotifications).where(eq(scheduledNotifications.userId, userId));

  it('09:30이 되면 공복·아침 알림을 하루 한 번 예약하고 보낸다', async () => {
    expect(await scheduleFixed(t.db, kst('2026-12-04T09:29:00'))).toBe(0);
    expect(await scheduleFixed(t.db, kst('2026-12-04T09:30:00'))).toBe(1);
    expect(await scheduleFixed(t.db, kst('2026-12-04T09:31:00'))).toBe(0); // 이미 있음

    const r = await sendDue(t.db, send, kst('2026-12-04T09:31:00'));
    expect(r.sent).toBe(1);
    expect(sent[0]!.payload.url).toBe('/flow/morning');
    // 두 번 보내지 않는다
    expect((await sendDue(t.db, send, kst('2026-12-04T09:32:00'))).sent).toBe(0);
    expect(sent).toHaveLength(1);
  });

  it('알림을 끄면 예약하지 않는다', async () => {
    const s = (
      await t.app.inject({ method: 'GET', url: '/api/settings', headers: { cookie } })
    ).json().settings;
    await t.app.inject({
      method: 'PUT',
      url: '/api/settings',
      headers: { cookie },
      payload: { ...s, alarmLunchMenuOn: false },
    });
    expect(await scheduleFixed(t.db, kst('2026-12-04T11:30:00'))).toBe(0);
  });

  it('이미 기록했으면 보내지 않고 취소', async () => {
    await scheduleFixed(t.db, kst('2026-12-04T11:30:00'));
    // 점심을 기록한 것으로: 예약 날짜(12월 4일)에 맞춰 식사를 직접 넣는다
    const now = new Date();
    await t.app.inject({
      method: 'POST',
      url: '/api/meals',
      headers: { cookie },
      payload: {
        type: 'LUNCH',
        eatenAt: new Date(now.getTime() - 60000).toISOString(),
        menu: '국수',
      },
    });
    // 오늘 날짜로 예약을 옮겨 기록과 같은 날로 맞춘다
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(now);
    await t.db.update(scheduledNotifications).set({ localDate: today });
    const r = await sendDue(t.db, send, kst('2026-12-04T11:31:00'));
    expect(r.canceled).toBe(1);
    expect(sent).toHaveLength(0);
    expect((await rows())[0]!.status).toBe('CANCELED');
  });

  it('30분보다 늦은 예약은 건너뛴다', async () => {
    await scheduleFixed(t.db, kst('2026-12-04T13:30:00'));
    const r = await sendDue(t.db, send, kst('2026-12-04T14:01:00'));
    expect(r.skipped).toBe(1);
    expect(sent).toHaveLength(0);
  });

  it('저녁 식후: 저녁 식사 + 2시간에 그 식사와 연결해 보낸다', async () => {
    const eatenAt = new Date(Date.now() - 10 * 60000);
    const meal = await t.app.inject({
      method: 'POST',
      url: '/api/meals',
      headers: { cookie },
      payload: { type: 'DINNER', eatenAt: eatenAt.toISOString(), menu: '된장국' },
    });
    const id = meal.json().meal.id;
    const at = new Date(eatenAt.getTime() + 2 * 3600000 + 60000);
    expect((await sendDue(t.db, send, new Date(at.getTime() - 2 * 60000))).sent).toBe(0);
    const r = await sendDue(t.db, send, at);
    expect(r.sent).toBe(1);
    expect(sent[0]!.payload.url).toBe(`/new/glucose?slot=DINNER_POST&meal=${id}`);
  });

  it('저녁 약 누락: 저녁에 먹는 약이 없으면 보내지 않는다', async () => {
    await scheduleFixed(t.db, kst('2026-12-04T21:00:00'));
    expect((await sendDue(t.db, send, kst('2026-12-04T21:01:00'))).canceled).toBe(1);
  });

  it('만료된 구독(410)은 지운다', async () => {
    fail410 = true;
    await scheduleFixed(t.db, kst('2026-12-04T09:30:00'));
    const r = await sendDue(t.db, send, kst('2026-12-04T09:31:00'));
    expect(r.failed).toBe(1);
    const subs = await t.db
      .select()
      .from(pushSubscriptions)
      .where(and(eq(pushSubscriptions.userId, userId)));
    expect(subs).toHaveLength(0);
  });
});
