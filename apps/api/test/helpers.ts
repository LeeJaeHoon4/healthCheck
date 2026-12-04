import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import { buildApp } from '../src/app';
import { createDb } from '../src/db/client';
import { createUser } from '../src/modules/auth/service';

export const url = process.env.DATABASE_URL;

export async function setupTestApp() {
  const client = postgres(url ?? '', { max: 1, onnotice: () => {} });
  await migrate(drizzle(client), {
    migrationsFolder: fileURLToPath(new URL('../drizzle', import.meta.url)),
  });
  await client.end();
  const { db, ping, close } = createDb(url ?? '');
  const app = await buildApp({ db, ping, cookieSecure: false, loginRateLimit: 1000 });

  async function reset() {
    await db.execute(sql`truncate table users restart identity cascade`);
  }

  /** 사용자를 만들고 로그인한 쿠키를 돌려준다 */
  async function userWithCookie(loginId: string) {
    await createUser(db, { loginId, password: 'password-123' });
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { loginId, password: 'password-123' },
    });
    const c = res.cookies.find((x) => x.name === 'hc_session');
    return `hc_session=${c?.value}`;
  }

  return {
    app,
    db,
    reset,
    userWithCookie,
    close: async () => {
      await app.close();
      await close();
    },
  };
}

/** 지금으로부터 minutes분 전 */
export const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60000);
