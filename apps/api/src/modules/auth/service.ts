import type { UserRole } from '@hc/shared';
import { and, eq, gt } from 'drizzle-orm';
import type { Db } from '../../db/client';
import { sessions, settings, users } from '../../db/schema';
import { getDummyHash, hashPassword, hashToken, newSessionToken, verifyPassword } from './crypto';

export const SESSION_DAYS = 30;
export const MAX_FAILED_LOGINS = 5;
export const LOCK_MINUTES = 10;

const DAY_MS = 24 * 60 * 60 * 1000;

export interface AuthUser {
  id: number;
  loginId: string;
  role: UserRole;
  timezone: string;
}

export type LoginResult =
  | { ok: true; token: string; expiresAt: Date; user: AuthUser }
  | { ok: false; reason: 'INVALID_CREDENTIALS' }
  | { ok: false; reason: 'LOCKED'; lockedUntil: Date };

const toAuthUser = (u: typeof users.$inferSelect): AuthUser => ({
  id: u.id,
  loginId: u.loginId,
  role: u.role,
  timezone: u.timezone,
});

/** 계정 만들기 (CLI 전용). 설정 행도 함께 만든다 */
export async function createUser(
  db: Db,
  input: { loginId: string; password: string; role?: UserRole; timezone?: string },
): Promise<AuthUser> {
  const passwordHash = await hashPassword(input.password);
  return db.transaction(async (tx) => {
    const [user] = await tx
      .insert(users)
      .values({
        loginId: input.loginId,
        passwordHash,
        role: input.role ?? 'USER',
        ...(input.timezone ? { timezone: input.timezone } : {}),
      })
      .returning();
    if (!user) throw new Error('사용자를 만들지 못했습니다');
    await tx.insert(settings).values({ userId: user.id });
    return toAuthUser(user);
  });
}

export async function login(
  db: Db,
  input: { loginId: string; password: string; userAgent?: string },
  now = new Date(),
): Promise<LoginResult> {
  const [user] = await db.select().from(users).where(eq(users.loginId, input.loginId)).limit(1);

  if (!user || !user.active) {
    // 아이디가 없을 때도 비슷한 시간이 걸리게 해서, 응답 시간으로 아이디 존재 여부를 알 수 없게 한다
    await verifyPassword(await getDummyHash(), input.password);
    return { ok: false, reason: 'INVALID_CREDENTIALS' };
  }

  if (user.lockedUntil && user.lockedUntil > now) {
    return { ok: false, reason: 'LOCKED', lockedUntil: user.lockedUntil };
  }

  const valid = await verifyPassword(user.passwordHash, input.password);
  if (!valid) {
    const failed = user.failedLoginCount + 1;
    if (failed >= MAX_FAILED_LOGINS) {
      const lockedUntil = new Date(now.getTime() + LOCK_MINUTES * 60 * 1000);
      await db.update(users).set({ failedLoginCount: 0, lockedUntil }).where(eq(users.id, user.id));
      return { ok: false, reason: 'LOCKED', lockedUntil };
    }
    await db.update(users).set({ failedLoginCount: failed }).where(eq(users.id, user.id));
    return { ok: false, reason: 'INVALID_CREDENTIALS' };
  }

  await db
    .update(users)
    .set({ failedLoginCount: 0, lockedUntil: null })
    .where(eq(users.id, user.id));

  return {
    ok: true,
    ...(await startSession(db, user, input.userAgent, now)),
    user: toAuthUser(user),
  };
}

/** 세션을 만든다. 쿠키에 줄 토큰 원문은 여기서만 나오고 DB에는 해시만 남는다 */
export async function startSession(
  db: Db,
  user: { id: number },
  userAgent: string | undefined,
  now = new Date(),
  days = SESSION_DAYS,
) {
  const token = newSessionToken();
  const expiresAt = new Date(now.getTime() + days * DAY_MS);
  await db.insert(sessions).values({
    userId: user.id,
    tokenHash: hashToken(token),
    expiresAt,
    userAgent: userAgent?.slice(0, 300),
  });
  return { token, expiresAt };
}

export { toAuthUser };

export async function logout(db: Db, token: string): Promise<void> {
  await db.delete(sessions).where(eq(sessions.tokenHash, hashToken(token)));
}

/**
 * 쿠키의 토큰으로 로그인한 사용자를 찾는다.
 * 만료가 하루 이상 지난 세션이면(남은 기간 < 29일) 만료일을 다시 30일 뒤로 늘린다.
 */
export async function findSession(
  db: Db,
  token: string,
  now = new Date(),
): Promise<{ user: AuthUser; expiresAt: Date; extended: boolean } | null> {
  const tokenHash = hashToken(token);
  const [row] = await db
    .select({ session: sessions, user: users })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(
      and(eq(sessions.tokenHash, tokenHash), gt(sessions.expiresAt, now), eq(users.active, true)),
    )
    .limit(1);
  if (!row) return null;

  let expiresAt = row.session.expiresAt;
  let extended = false;
  if (expiresAt.getTime() - now.getTime() < (SESSION_DAYS - 1) * DAY_MS) {
    expiresAt = new Date(now.getTime() + SESSION_DAYS * DAY_MS);
    await db.update(sessions).set({ expiresAt }).where(eq(sessions.id, row.session.id));
    extended = true;
  }
  return { user: toAuthUser(row.user), expiresAt, extended };
}
