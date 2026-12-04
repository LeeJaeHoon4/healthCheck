/**
 * 체험 계정: 남에게 보여 줄 수 있게 2주치 예시 기록을 넣고, 매일 처음 상태로 되돌린다.
 * 실제 사용자 기록과는 user_id로 완전히 나뉘어 있다.
 */
import { addDays, localDate, localMinutes, zonedInstant } from '@hc/shared';
import { and, eq } from 'drizzle-orm';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Db } from '../../db/client';
import {
  glucoseReadings,
  meals,
  medicationLogs,
  medications,
  memos,
  pushSubscriptions,
  scheduledNotifications,
  settings,
  users,
  visits,
} from '../../db/schema';
import { randomBytes } from 'node:crypto';
import { lt } from 'drizzle-orm';
import { hashPassword } from '../auth/crypto';
import { sessions } from '../../db/schema';

export interface DemoConfig {
  loginId: string;
}

export const DEMO_TZ = 'Asia/Seoul';
const DAYS = 14;

/** 체험 계정이면 막는 preHandler (비밀번호·시간대 변경, 알림 구독) */
export function blockDemo(demo: DemoConfig | null | undefined, message: string) {
  return async (req: FastifyRequest, reply: FastifyReply) => {
    if (demo && req.user?.loginId === demo.loginId) {
      return reply.code(403).send({ code: 'DEMO', message });
    }
  };
}

/** 날짜마다 같은 값이 나오는 난수 (mulberry32) */
function rng(seed: string) {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const BREAKFAST = [
  '토스트, 우유',
  '현미밥, 된장국, 계란말이',
  '그릭요거트, 바나나',
  '고구마, 삶은 달걀',
  '오트밀, 블루베리',
];
const LUNCH = [
  '김치찌개, 현미밥',
  '비빔밥',
  '칼국수',
  '제육볶음, 쌈채소',
  '샐러드, 닭가슴살',
  '순두부찌개',
  '짜장면',
];
const DINNER = [
  '된장찌개, 고등어구이',
  '닭볶음탕',
  '연어 샐러드',
  '불고기, 잡곡밥',
  '두부조림, 나물',
  '삼겹살, 상추쌈',
];
const MEMOS: [string, string[]][] = [
  ['저녁 먹고 30분 걷기', ['운동']],
  ['오후에 살짝 어지러웠음', ['컨디션', '저혈당 증상']],
  ['잠을 잘 못 잤음', ['컨디션']],
];

/** 체험 계정을 만들거나(없으면) 처음 상태로 되돌린다 */
export async function resetDemo(db: Db, demo: DemoConfig, now = new Date()) {
  // 비밀번호로는 들어올 수 없게 아무도 모르는 값으로 (들어오는 길은 '데모 체험해보기' 버튼뿐)
  const passwordHash = await hashPassword(randomBytes(32).toString('base64url'));
  await db.transaction(async (tx) => {
    let [u] = await tx.select().from(users).where(eq(users.loginId, demo.loginId));
    if (!u) {
      [u] = await tx
        .insert(users)
        .values({ loginId: demo.loginId, passwordHash, role: 'USER', timezone: DEMO_TZ })
        .returning();
    } else {
      await tx
        .update(users)
        .set({
          passwordHash,
          role: 'USER',
          timezone: DEMO_TZ,
          active: true,
          failedLoginCount: 0,
          lockedUntil: null,
        })
        .where(eq(users.id, u.id));
    }
    const userId = u!.id;

    for (const t of [
      glucoseReadings,
      medicationLogs,
      meals,
      memos,
      visits,
      scheduledNotifications,
      pushSubscriptions,
    ]) {
      await tx.delete(t).where(eq(t.userId, userId));
    }
    await tx.delete(medications).where(eq(medications.userId, userId));
    await tx.delete(sessions).where(and(eq(sessions.userId, userId), lt(sessions.expiresAt, now)));
    await tx.delete(settings).where(eq(settings.userId, userId));
    await tx.insert(settings).values({ userId });

    const [pill, insulin] = await tx
      .insert(medications)
      .values([
        { userId, name: '메트포르민 500mg', kind: 'PILL', morning: true, evening: true },
        { userId, name: '란투스', kind: 'INSULIN', morning: true, evening: false, defaultDose: 12 },
      ])
      .returning();

    const today = localDate(now, DEMO_TZ);
    const nowMin = localMinutes(now, DEMO_TZ);
    await tx.insert(visits).values({ userId, visitDate: addDays(today, -DAYS), memo: '정기 진료' });

    for (let i = DAYS - 1; i >= 0; i--) {
      const date = addDays(today, -i);
      const r = rng(`${demo.loginId}:${date}`);
      const at = (h: number, m: number) => zonedInstant(date, h * 60 + m, DEMO_TZ);
      const pick = <T>(arr: T[]) => arr[Math.floor(r() * arr.length)]!;
      const val = (lo: number, hi: number) => Math.round(lo + r() * (hi - lo));
      /** 오늘은 지금 시각 전의 것만 */
      const due = (h: number, m: number) => i > 0 || nowMin >= h * 60 + m;
      // 가끔 놓친 기록 (보여 줄 고·저혈당 날은 빼지 않는다)
      const skipSome = () => i > 0 && ![4, 5, 7].includes(i) && r() < 0.08;

      // 아침: 공복 → 약 → 메뉴
      if (due(9, 20) && !skipSome()) {
        await tx.insert(glucoseReadings).values({
          userId,
          value: i === 5 ? 132 : val(84, 118),
          slot: 'FASTING',
          measuredAt: at(9, 15 + Math.floor(r() * 15)),
          recordDate: date,
        });
      }
      if (due(9, 30)) {
        const partial = i === 9; // 하루는 인슐린만
        const items = partial ? [insulin!] : [pill!, insulin!];
        await tx.insert(medicationLogs).values(
          items.map((m) => ({
            userId,
            medicationId: m.id,
            slot: 'MORNING' as const,
            takenAt: at(9, 32),
            dose: m.kind === 'INSULIN' ? (i === 3 ? 14 : 12) : null,
            recordDate: date,
          })),
        );
        await tx.insert(meals).values({
          userId,
          type: 'BREAKFAST',
          eatenAt: at(9, 40),
          menu: pick(BREAKFAST),
          recordDate: date,
        });
      }

      // 점심
      if (due(12, 10)) {
        const [lunch] = await tx
          .insert(meals)
          .values({
            userId,
            type: 'LUNCH',
            eatenAt: at(12, 10),
            menu: pick(LUNCH),
            recordDate: date,
          })
          .returning();
        if (due(14, 15) && !skipSome()) {
          await tx.insert(glucoseReadings).values({
            userId,
            value: i === 7 ? 196 : val(112, 168),
            slot: 'LUNCH_POST',
            measuredAt: at(14, 10 + Math.floor(r() * 10)),
            mealId: lunch!.id,
            recordDate: date,
          });
        }
      }
      if (i === 2 && due(15, 30)) {
        await tx.insert(meals).values({
          userId,
          type: 'SNACK',
          eatenAt: at(15, 30),
          menu: '사과 반 개',
          recordDate: date,
        });
      }

      // 저녁: 약 → 메뉴 → 식후
      if (!due(19, 10)) continue;
      if (i === 6) {
        // 하루는 저녁을 안 먹음
        await tx.insert(meals).values({
          userId,
          type: 'DINNER',
          eatenAt: at(19, 0),
          menu: '',
          skipped: true,
          recordDate: date,
        });
        continue;
      }
      await tx.insert(medicationLogs).values({
        userId,
        medicationId: pill!.id,
        slot: 'EVENING',
        takenAt: at(19, 0),
        recordDate: date,
      });
      const [dinner] = await tx
        .insert(meals)
        .values({
          userId,
          type: 'DINNER',
          eatenAt: at(19, 10),
          menu: pick(DINNER),
          recordDate: date,
        })
        .returning();
      if (due(21, 15) && !skipSome()) {
        await tx.insert(glucoseReadings).values({
          userId,
          value: i === 4 ? 64 : val(108, 172),
          slot: 'DINNER_POST',
          measuredAt: at(21, 12),
          mealId: dinner!.id,
          recordDate: date,
          memo: i === 4 ? '식은땀, 사탕 먹음' : null,
        });
      }
      if (i % 4 === 1) {
        const [content, tags] = MEMOS[i % MEMOS.length]!;
        await tx
          .insert(memos)
          .values({ userId, content, tags, writtenAt: at(21, 30), recordDate: date });
      }
    }
  });
}

/** 매일 04시(서울)가 지나면 한 번 되돌린다. 서버가 켜질 때도 한 번 */
export function startDemoReset(
  db: Db,
  demo: DemoConfig,
  log: { info: (o: object, m: string) => void; error: (o: object, m: string) => void },
) {
  let lastDate: string | null = null;
  const tick = async () => {
    const now = new Date();
    const date = localDate(now, DEMO_TZ);
    if (lastDate === date || (lastDate !== null && localMinutes(now, DEMO_TZ) < 4 * 60)) return;
    try {
      await resetDemo(db, demo, now);
      lastDate = date;
      log.info({ loginId: demo.loginId }, '체험 계정을 처음 상태로 되돌렸습니다');
    } catch (err) {
      log.error({ err }, '체험 계정 초기화 실패');
    }
  };
  void tick();
  const timer = setInterval(() => void tick(), 10 * 60 * 1000);
  return () => clearInterval(timer);
}
