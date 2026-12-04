import type { Targets } from '@hc/shared';
import { DEFAULT_TARGETS } from '@hc/shared';
import { eq } from 'drizzle-orm';
import type { Db } from '../../db/client';
import { settings } from '../../db/schema';

export async function getSettings(db: Db, userId: number) {
  const [row] = await db.select().from(settings).where(eq(settings.userId, userId));
  if (row) return row;
  // createUser가 만들지만, 없으면 기본값으로 만든다
  const [created] = await db.insert(settings).values({ userId }).onConflictDoNothing().returning();
  return created ?? (await db.select().from(settings).where(eq(settings.userId, userId)))[0]!;
}

export async function getTargets(db: Db, userId: number): Promise<Targets> {
  const s = await getSettings(db, userId).catch(() => null);
  if (!s) return { ...DEFAULT_TARGETS };
  return {
    fasting: s.targetFasting,
    post: s.targetPost,
    tolerance: s.tolerance,
    hypo: s.hypoThreshold,
  };
}
