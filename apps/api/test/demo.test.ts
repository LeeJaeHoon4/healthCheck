/**
 * 체험 계정 통합 테스트 (DATABASE_URL이 없으면 건너뜀)
 */
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { sql } from 'drizzle-orm';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import { createDb } from '../src/db/client';
import { createUser } from '../src/modules/auth/service';
import { resetDemo } from '../src/modules/demo/service';
import { url } from './helpers';

const demo = { loginId: 'demo' };

describe.skipIf(!url)('체험 계정', () => {
  const { db, ping, close } = createDb(url ?? '');
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeAll(async () => {
    const client = postgres(url ?? '', { max: 1, onnotice: () => {} });
    await migrate(drizzle(client), {
      migrationsFolder: fileURLToPath(new URL('../drizzle', import.meta.url)),
    });
    await client.end();
    app = await buildApp({ db, ping, cookieSecure: false, loginRateLimit: 1000, demo });
  });
  beforeEach(async () => {
    await db.execute(sql`truncate table users restart identity cascade`);
  });
  afterAll(async () => {
    await app?.close();
    await close();
  });

  /** '데모 체험해보기' 버튼 */
  const demoLogin = async () => {
    const res = await app.inject({ method: 'POST', url: '/api/auth/demo' });
    const c = res.cookies.find((x) => x.name === 'hc_session');
    return { res, cookie: `hc_session=${c?.value}` };
  };
  const login = async (loginId: string, password: string) => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { loginId, password },
    });
    const c = res.cookies.find((x) => x.name === 'hc_session');
    return { res, cookie: `hc_session=${c?.value}` };
  };
  const call = (cookie: string, method: string, path: string, payload?: unknown) =>
    app.inject({
      method: method as 'GET',
      url: path,
      headers: { cookie },
      payload: payload as object,
    });

  it('로그인 화면용 정보를 주고, 2주치 예시 기록이 들어 있다', async () => {
    await resetDemo(db, demo);
    const info = (await app.inject({ method: 'GET', url: '/api/demo' })).json();
    expect(info).toEqual({ enabled: true });

    const { res, cookie } = await demoLogin();
    expect(res.statusCode).toBe(200);
    expect(res.json().user.isDemo).toBe(true);
    const today = (await call(cookie, 'GET', '/api/today')).json();
    const from = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(
      new Date(Date.now() - 13 * 86400000),
    );
    const report = (await call(cookie, 'GET', `/api/report?from=${from}&to=${today.date}`)).json()
      .report;
    expect(report.hasData).toBe(true);
    expect(report.days).toBe(14);
    expect(report.high).toBeGreaterThan(0);
    expect(report.low).toBeGreaterThan(0);
    // 미래 시각 기록은 없다
    for (const r of today.readings)
      expect(new Date(r.measuredAt).getTime()).toBeLessThan(Date.now());
  });

  it('비밀번호·시간대 변경과 알림 구독은 막는다', async () => {
    await resetDemo(db, demo);
    const { cookie } = await demoLogin();
    // 비밀번호로는 들어올 수 없다
    expect((await login('demo', 'demo')).res.statusCode).toBe(401);
    expect(
      (
        await call(cookie, 'POST', '/api/me/password', {
          current: 'x',
          next: 'hacked-1234',
        })
      ).statusCode,
    ).toBe(403);
    expect((await call(cookie, 'PATCH', '/api/me', { timezone: 'UTC' })).statusCode).toBe(403);
    expect(
      (
        await call(cookie, 'POST', '/api/push/subscriptions', {
          endpoint: 'https://push.example.com/x',
          keys: { p256dh: 'p', auth: 'a' },
        })
      ).statusCode,
    ).toBe(403);
    // 기록은 남길 수 있다
    expect(
      (
        await call(cookie, 'POST', '/api/memos', {
          content: '방문자 메모',
          writtenAt: new Date(Date.now() - 60000).toISOString(),
        })
      ).statusCode,
    ).toBe(201);
  });

  it('되돌리면 방문자가 남긴 기록은 사라지고, 다른 사용자 기록은 그대로', async () => {
    await createUser(db, { loginId: 'owner', password: 'owner-pass-1' });
    const owner = (await login('owner', 'owner-pass-1')).cookie;
    await call(owner, 'POST', '/api/memos', {
      content: '내 메모',
      writtenAt: new Date(Date.now() - 60000).toISOString(),
    });
    // 일반 사용자는 isDemo false, 비밀번호 변경 가능
    expect((await call(owner, 'GET', '/api/me')).json().user.isDemo).toBe(false);

    await resetDemo(db, demo);
    const { cookie } = await demoLogin();
    await call(cookie, 'POST', '/api/memos', {
      content: '방문자 메모',
      writtenAt: new Date(Date.now() - 60000).toISOString(),
    });
    await resetDemo(db, demo);
    const memos = (await call(cookie, 'GET', '/api/today')).json().memos;
    expect(memos.some((m: { content: string }) => m.content === '방문자 메모')).toBe(false);
    const mine = (await call(owner, 'GET', '/api/today')).json().memos;
    expect(mine.map((m: { content: string }) => m.content)).toEqual(['내 메모']);
  });

  it('체험 계정이 꺼져 있으면 버튼 API는 404', async () => {
    const off = await buildApp({ db, ping, cookieSecure: false });
    expect((await off.inject({ method: 'GET', url: '/api/demo' })).json()).toEqual({
      enabled: false,
    });
    expect((await off.inject({ method: 'POST', url: '/api/auth/demo' })).statusCode).toBe(404);
    await off.close();
  });
});
