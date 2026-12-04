/**
 * 설정·계정·진료일·사용자 관리 API 통합 테스트 (DATABASE_URL이 없으면 건너뜀)
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createUser } from '../src/modules/auth/service';
import { setupTestApp, url } from './helpers';

describe.skipIf(!url)('설정·계정 API', () => {
  let t: Awaited<ReturnType<typeof setupTestApp>>;
  let user: string;

  beforeAll(async () => {
    t = await setupTestApp();
  });
  beforeEach(async () => {
    await t.reset();
    user = await t.userWithCookie('plain');
  });
  afterAll(async () => {
    await t?.close();
  });

  const call = (cookie: string, method: string, path: string, payload?: unknown) =>
    t.app.inject({
      method: method as 'GET',
      url: path,
      headers: { cookie },
      payload: payload as object,
    });

  const login = async (loginId: string, password: string) => {
    const res = await t.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { loginId, password },
    });
    const c = res.cookies.find((x) => x.name === 'hc_session');
    return { status: res.statusCode, cookie: c ? `hc_session=${c.value}` : '' };
  };

  it('설정: 기본값을 읽고, 바꾸면 그대로 저장된다', async () => {
    const res = await call(user, 'GET', '/api/settings');
    const s = res.json().settings;
    expect(s).toMatchObject({ targetFasting: 80, targetPost: 120, alarmFastingAt: '09:30' });
    const upd = await call(user, 'PUT', '/api/settings', {
      ...s,
      tolerance: 30,
      alarmLunchPostAt: '13:40',
    });
    expect(upd.statusCode).toBe(200);
    expect(upd.json().settings).toMatchObject({ tolerance: 30, alarmLunchPostAt: '13:40' });
    // 10분 단위가 아니면 거절
    const bad = await call(user, 'PUT', '/api/settings', { ...s, alarmFastingAt: '09:35' });
    expect(bad.statusCode).toBe(400);
  });

  it('비밀번호 변경: 지금 비밀번호가 맞아야 하고, 바꾸면 새 비밀번호로 로그인된다', async () => {
    const wrong = await call(user, 'POST', '/api/me/password', {
      current: 'nope',
      next: 'new-password-1',
    });
    expect(wrong.statusCode).toBe(400);
    const ok = await call(user, 'POST', '/api/me/password', {
      current: 'password-123',
      next: 'new-password-1',
    });
    expect(ok.statusCode).toBe(204);
    expect((await login('plain', 'password-123')).status).toBe(401);
    expect((await login('plain', 'new-password-1')).status).toBe(200);
    // 바꾼 기기의 로그인은 유지
    expect((await call(user, 'GET', '/api/me')).statusCode).toBe(200);
  });

  it('시간대 변경', async () => {
    const res = await call(user, 'PATCH', '/api/me', { timezone: 'America/New_York' });
    expect(res.json().user.timezone).toBe('America/New_York');
    expect((await call(user, 'PATCH', '/api/me', { timezone: 'Mars/Base' })).statusCode).toBe(400);
  });

  it('진료일: 추가·수정·삭제, 같은 날짜는 한 번', async () => {
    const a = await call(user, 'POST', '/api/visits', { visitDate: '2026-11-20', memo: '정기' });
    expect(a.statusCode).toBe(201);
    expect((await call(user, 'POST', '/api/visits', { visitDate: '2026-11-20' })).statusCode).toBe(
      409,
    );
    await call(user, 'POST', '/api/visits', { visitDate: '2026-12-18' });
    const list = await call(user, 'GET', '/api/visits');
    expect(list.json().visits.map((v: { visitDate: string }) => v.visitDate)).toEqual([
      '2026-12-18',
      '2026-11-20',
    ]);
    const id = a.json().visit.id;
    expect(
      (await call(user, 'PATCH', `/api/visits/${id}`, { visitDate: '2026-11-21' })).json().visit
        .visitDate,
    ).toBe('2026-11-21');
    expect((await call(user, 'DELETE', `/api/visits/${id}`)).statusCode).toBe(204);
  });

  it('사용자 관리: 관리자만 계정을 만들고 끌 수 있다', async () => {
    expect((await call(user, 'GET', '/api/admin/users')).statusCode).toBe(403);

    await createUser(t.db, { loginId: 'boss', password: 'boss-pass-1', role: 'ADMIN' });
    const admin = (await login('boss', 'boss-pass-1')).cookie;
    const created = await call(admin, 'POST', '/api/admin/users', {
      loginId: 'family',
      password: 'family-pass',
    });
    expect(created.statusCode).toBe(201);
    expect(
      (await call(admin, 'POST', '/api/admin/users', { loginId: 'family', password: 'x-12345678' }))
        .statusCode,
    ).toBe(409);
    const fam = await login('family', 'family-pass');
    expect(fam.status).toBe(200);

    // 끄면 바로 로그아웃되고 다시 로그인할 수 없다
    const id = created.json().user.id;
    await call(admin, 'PATCH', `/api/admin/users/${id}`, { active: false });
    expect((await call(fam.cookie, 'GET', '/api/me')).statusCode).toBe(401);
    expect((await login('family', 'family-pass')).status).toBe(401);
    // 내 계정은 못 끈다
    const meId = (await call(admin, 'GET', '/api/me')).json().user.id;
    expect(
      (await call(admin, 'PATCH', `/api/admin/users/${meId}`, { active: false })).statusCode,
    ).toBe(400);
  });

  it('리포트: 기간 통계와 마지막 진료일', async () => {
    await call(user, 'POST', '/api/visits', { visitDate: '2026-11-20' });
    const now = new Date();
    await call(user, 'POST', '/api/glucose', {
      value: 130,
      slot: 'FASTING',
      measuredAt: new Date(now.getTime() - 60000).toISOString(),
    });
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(now);
    const res = await call(user, 'GET', `/api/report?from=2026-11-21&to=${today}`);
    expect(res.statusCode).toBe(200);
    const { report, lastVisit } = res.json();
    expect(lastVisit).toBe('2026-11-20');
    expect(report.slots.FASTING.avg).toBe(130);
    expect(report.high).toBe(1);
    expect(report.hasData).toBe(true);
  });
});
