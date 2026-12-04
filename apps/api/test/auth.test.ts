/**
 * 실제 PostgreSQL로 도는 통합 테스트. DATABASE_URL이 없으면 건너뛴다.
 * (로컬: pnpm db:up 후 실행, CI: postgres 서비스 사용)
 */
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import { createDb } from '../src/db/client';
import { users } from '../src/db/schema';
import { createUser, findSession } from '../src/modules/auth/service';

const url = process.env.DATABASE_URL;

describe.skipIf(!url)('인증 API', () => {
  const { db, ping, close } = createDb(url ?? '');
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeAll(async () => {
    const client = postgres(url ?? '', { max: 1, onnotice: () => {} });
    await migrate(drizzle(client), {
      migrationsFolder: fileURLToPath(new URL('../drizzle', import.meta.url)),
    });
    await client.end();
    app = await buildApp({ db, ping, cookieSecure: false, loginRateLimit: 1000 });
  });

  beforeEach(async () => {
    await db.execute(sql`truncate table users restart identity cascade`);
    await createUser(db, { loginId: 'tester', password: 'correct-horse', role: 'ADMIN' });
  });

  afterAll(async () => {
    await app?.close();
    await close();
  });

  const loginAs = (password: string) =>
    app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { loginId: 'tester', password },
    });

  const cookieOf = (res: { cookies: { name: string; value: string }[] }) => {
    const c = res.cookies.find((x) => x.name === 'hc_session');
    return c ? `hc_session=${c.value}` : '';
  };

  it('맞는 비밀번호면 세션 쿠키를 주고, 그 쿠키로 /api/me가 된다', async () => {
    const res = await loginAs('correct-horse');
    expect(res.statusCode).toBe(200);
    expect(res.json().user).toMatchObject({
      loginId: 'tester',
      role: 'ADMIN',
      timezone: 'Asia/Seoul',
    });
    const setCookie = res.cookies.find((c) => c.name === 'hc_session');
    expect(setCookie?.httpOnly).toBe(true);
    expect(setCookie?.sameSite).toBe('Lax');

    const me = await app.inject({
      method: 'GET',
      url: '/api/me',
      headers: { cookie: cookieOf(res) },
    });
    expect(me.statusCode).toBe(200);
    expect(me.json().user.loginId).toBe('tester');
  });

  it('쿠키가 없으면 401', async () => {
    const me = await app.inject({ method: 'GET', url: '/api/me' });
    expect(me.statusCode).toBe(401);
  });

  it('틀린 비밀번호와 없는 아이디는 같은 401 응답', async () => {
    const wrong = await loginAs('nope');
    const unknown = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { loginId: 'ghost', password: 'whatever' },
    });
    expect(wrong.statusCode).toBe(401);
    expect(unknown.statusCode).toBe(401);
    expect(wrong.json()).toEqual(unknown.json());
  });

  it('5번 틀리면 잠기고, 잠긴 동안은 맞는 비밀번호도 423', async () => {
    for (let i = 0; i < 4; i++) expect((await loginAs('nope')).statusCode).toBe(401);
    const fifth = await loginAs('nope');
    expect(fifth.statusCode).toBe(423);
    expect(fifth.json().code).toBe('LOCKED');
    expect((await loginAs('correct-horse')).statusCode).toBe(423);
  });

  it('성공하면 실패 횟수가 초기화된다', async () => {
    for (let i = 0; i < 4; i++) await loginAs('nope');
    expect((await loginAs('correct-horse')).statusCode).toBe(200);
    const [u] = await db.select().from(users);
    expect(u?.failedLoginCount).toBe(0);
  });

  it('로그아웃하면 그 쿠키로는 더 이상 안 된다', async () => {
    const res = await loginAs('correct-horse');
    const cookie = cookieOf(res);
    const out = await app.inject({ method: 'POST', url: '/api/auth/logout', headers: { cookie } });
    expect(out.statusCode).toBe(204);
    const me = await app.inject({ method: 'GET', url: '/api/me', headers: { cookie } });
    expect(me.statusCode).toBe(401);
  });

  it('로그인 요청이 분당 한도를 넘으면 429', async () => {
    const limited = await buildApp({ db, ping, cookieSecure: false, loginRateLimit: 2 });
    const hit = () =>
      limited.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { loginId: 'tester', password: 'x' },
      });
    await hit();
    await hit();
    const res = await hit();
    expect(res.statusCode).toBe(429);
    expect(res.json().code).toBe('RATE_LIMIT');
    expect(res.json().message).toMatch(/초 뒤에 다시 시도해 주세요/);
    await limited.close();
  });

  it('하루 이상 지난 세션은 만료일이 다시 30일 뒤로 늘어난다', async () => {
    const res = await loginAs('correct-horse');
    const token = cookieOf(res).split('=')[1] ?? '';
    const twoDaysLater = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
    const found = await findSession(db, token, twoDaysLater);
    expect(found?.extended).toBe(true);
    const days = ((found?.expiresAt.getTime() ?? 0) - twoDaysLater.getTime()) / 86_400_000;
    expect(Math.round(days)).toBe(30);
  });
});
