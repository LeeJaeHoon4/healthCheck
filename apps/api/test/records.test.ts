/**
 * 기록 API 통합 테스트 (DATABASE_URL이 없으면 건너뜀)
 */
import { localDate } from '@hc/shared';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { scheduledNotifications } from '../src/db/schema';
import { minutesAgo, setupTestApp, url } from './helpers';

const TZ = 'Asia/Seoul';
const today = () => localDate(new Date(), TZ);

describe.skipIf(!url)('기록 API', () => {
  let t: Awaited<ReturnType<typeof setupTestApp>>;
  let me: string;
  let other: string;

  beforeAll(async () => {
    t = await setupTestApp();
  });
  beforeEach(async () => {
    await t.reset();
    me = await t.userWithCookie('me');
    other = await t.userWithCookie('other');
  });
  afterAll(async () => {
    await t?.close();
  });

  const call = (cookie: string, method: string, url: string, payload?: unknown) =>
    t.app.inject({
      method: method as 'GET',
      url,
      headers: { cookie },
      payload: payload as object,
    });

  const range = () => `from=${today()}&to=${today()}`;

  // ---------- 공통 ----------
  it('로그인하지 않으면 401', async () => {
    const res = await t.app.inject({ method: 'GET', url: `/api/glucose?${range()}` });
    expect(res.statusCode).toBe(401);
  });

  // ---------- 혈당 ----------
  describe('혈당', () => {
    it('저장하면 판정을 함께 돌려주고, 목록에 나온다', async () => {
      const res = await call(me, 'POST', '/api/glucose', {
        value: 150,
        slot: 'FASTING',
        measuredAt: minutesAgo(1).toISOString(),
      });
      expect(res.statusCode).toBe(201);
      expect(res.json().judgement).toBe('HIGH'); // 80 + 20 초과
      const list = await call(me, 'GET', `/api/glucose?${range()}`);
      expect(list.json().readings).toHaveLength(1);
    });

    it('미래 시각·7일보다 오래된 시각·범위 밖 값은 거절', async () => {
      const future = await call(me, 'POST', '/api/glucose', {
        value: 100,
        slot: 'OTHER',
        measuredAt: new Date(Date.now() + 10 * 60000).toISOString(),
      });
      expect(future.statusCode).toBe(400);
      const old = await call(me, 'POST', '/api/glucose', {
        value: 100,
        slot: 'OTHER',
        measuredAt: minutesAgo(8 * 24 * 60).toISOString(),
      });
      expect(old.statusCode).toBe(400);
      const big = await call(me, 'POST', '/api/glucose', {
        value: 1000,
        slot: 'OTHER',
        measuredAt: minutesAgo(1).toISOString(),
      });
      expect(big.statusCode).toBe(400);
    });

    it('같은 날 같은 시점은 확인을 받아야 추가 저장', async () => {
      const body = { value: 90, slot: 'FASTING', measuredAt: minutesAgo(5).toISOString() };
      expect((await call(me, 'POST', '/api/glucose', body)).statusCode).toBe(201);
      const dup = await call(me, 'POST', '/api/glucose', body);
      expect(dup.statusCode).toBe(409);
      expect(dup.json().code).toBe('DUPLICATE_SLOT');
      const ok = await call(me, 'POST', '/api/glucose', { ...body, allowDuplicate: true });
      expect(ok.statusCode).toBe(201);
      // 기타는 몇 번이든
      const o = { value: 90, slot: 'OTHER', measuredAt: minutesAgo(3).toISOString() };
      expect((await call(me, 'POST', '/api/glucose', o)).statusCode).toBe(201);
      expect((await call(me, 'POST', '/api/glucose', o)).statusCode).toBe(201);
    });

    it('식후 혈당은 식사 날짜를 따르고, 식사를 지우면 연결이 풀려 보인다', async () => {
      const meal = await call(me, 'POST', '/api/meals', {
        type: 'LUNCH',
        eatenAt: minutesAgo(120).toISOString(),
        menu: '김치찌개',
      });
      const mealId = meal.json().meal.id;
      const g = await call(me, 'POST', '/api/glucose', {
        value: 140,
        slot: 'LUNCH_POST',
        measuredAt: minutesAgo(1).toISOString(),
        mealId,
      });
      expect(g.statusCode).toBe(201);
      expect(g.json().reading.recordDate).toBe(meal.json().meal.recordDate);

      await call(me, 'DELETE', `/api/meals/${mealId}`);
      const after = await call(me, 'GET', `/api/glucose/${g.json().reading.id}`);
      expect(after.json().reading.mealId).toBeNull();
      // 되돌리면 연결도 돌아온다
      await call(me, 'POST', `/api/meals/${mealId}/restore`);
      const back = await call(me, 'GET', `/api/glucose/${g.json().reading.id}`);
      expect(back.json().reading.mealId).toBe(mealId);
    });

    it('공복에는 식사를 연결할 수 없다', async () => {
      const meal = await call(me, 'POST', '/api/meals', {
        type: 'LUNCH',
        eatenAt: minutesAgo(120).toISOString(),
        menu: '국수',
      });
      const res = await call(me, 'POST', '/api/glucose', {
        value: 100,
        slot: 'FASTING',
        measuredAt: minutesAgo(1).toISOString(),
        mealId: meal.json().meal.id,
      });
      expect(res.statusCode).toBe(400);
    });

    it('수정·삭제·되돌리기', async () => {
      const id = (
        await call(me, 'POST', '/api/glucose', {
          value: 100,
          slot: 'OTHER',
          measuredAt: minutesAgo(1).toISOString(),
        })
      ).json().reading.id;
      const upd = await call(me, 'PATCH', `/api/glucose/${id}`, {
        value: 60,
        slot: 'OTHER',
        measuredAt: minutesAgo(1).toISOString(),
      });
      expect(upd.json().judgement).toBe('LOW');
      expect((await call(me, 'DELETE', `/api/glucose/${id}`)).statusCode).toBe(204);
      expect((await call(me, 'GET', `/api/glucose/${id}`)).statusCode).toBe(404);
      expect((await call(me, 'POST', `/api/glucose/${id}/restore`)).statusCode).toBe(200);
      expect((await call(me, 'GET', `/api/glucose/${id}`)).json().reading.value).toBe(60);
    });

    it('다른 사용자의 기록은 보거나 고치거나 지울 수 없다', async () => {
      const id = (
        await call(me, 'POST', '/api/glucose', {
          value: 100,
          slot: 'OTHER',
          measuredAt: minutesAgo(1).toISOString(),
        })
      ).json().reading.id;
      expect((await call(other, 'GET', `/api/glucose/${id}`)).statusCode).toBe(404);
      expect(
        (
          await call(other, 'PATCH', `/api/glucose/${id}`, {
            value: 1,
            slot: 'OTHER',
            measuredAt: minutesAgo(1).toISOString(),
          })
        ).statusCode,
      ).toBe(404);
      expect((await call(other, 'DELETE', `/api/glucose/${id}`)).statusCode).toBe(404);
      expect((await call(other, 'GET', `/api/glucose?${range()}`)).json().readings).toHaveLength(0);
    });
  });

  // ---------- 식사 ----------
  describe('식사', () => {
    const pendingDinner = async () =>
      t.db
        .select()
        .from(scheduledNotifications)
        .where(
          and(
            eq(scheduledNotifications.kind, 'DINNER_POST'),
            eq(scheduledNotifications.status, 'PENDING'),
          ),
        );

    it('끼니는 하루 1번(간식 제외), 중복이면 기존 기록 id를 준다', async () => {
      const b = { type: 'BREAKFAST', eatenAt: minutesAgo(10).toISOString(), menu: '토스트' };
      const first = await call(me, 'POST', '/api/meals', b);
      const dup = await call(me, 'POST', '/api/meals', b);
      expect(dup.statusCode).toBe(409);
      expect(dup.json().existingId).toBe(first.json().meal.id);
      const s = { type: 'SNACK', eatenAt: minutesAgo(5).toISOString(), menu: '사과' };
      expect((await call(me, 'POST', '/api/meals', s)).statusCode).toBe(201);
      expect((await call(me, 'POST', '/api/meals', s)).statusCode).toBe(201);
      // 지우면 다시 기록할 수 있다
      await call(me, 'DELETE', `/api/meals/${first.json().meal.id}`);
      expect((await call(me, 'POST', '/api/meals', b)).statusCode).toBe(201);
      // 그러면 지운 것은 되돌릴 수 없다
      const r = await call(me, 'POST', `/api/meals/${first.json().meal.id}/restore`);
      expect(r.statusCode).toBe(409);
    });

    it('저녁을 저장하면 식사+2시간에 알림을 예약하고, 시각을 고치면 다시 맞추고, 지우면 취소', async () => {
      const eatenAt = minutesAgo(10);
      const res = await call(me, 'POST', '/api/meals', {
        type: 'DINNER',
        eatenAt: eatenAt.toISOString(),
        menu: '된장국',
      });
      expect(res.statusCode).toBe(201);
      expect(new Date(res.json().notifyAt).getTime()).toBe(eatenAt.getTime() + 2 * 3600000);
      expect(await pendingDinner()).toHaveLength(1);

      const id = res.json().meal.id;
      const later = minutesAgo(5);
      const upd = await call(me, 'PATCH', `/api/meals/${id}`, {
        type: 'DINNER',
        eatenAt: later.toISOString(),
        menu: '된장국',
      });
      expect(new Date(upd.json().notifyAt).getTime()).toBe(later.getTime() + 2 * 3600000);
      const rows = await pendingDinner();
      expect(rows).toHaveLength(1);
      expect(rows[0]!.sendAt.getTime()).toBe(later.getTime() + 2 * 3600000);

      await call(me, 'DELETE', `/api/meals/${id}`);
      expect(await pendingDinner()).toHaveLength(0);
      await call(me, 'POST', `/api/meals/${id}/restore`);
      expect(await pendingDinner()).toHaveLength(1);
    });

    it('늦게 기록해서 2시간이 지났으면 예약하지 않고 지금 기록할지 묻는다', async () => {
      const res = await call(me, 'POST', '/api/meals', {
        type: 'DINNER',
        eatenAt: minutesAgo(150).toISOString(),
        menu: '비빔밥',
      });
      expect(res.json()).toMatchObject({ notifyAt: null, askPostNow: true });
      expect(await pendingDinner()).toHaveLength(0);
    });

    it("'안 먹음'은 메뉴 없이 저장되고 알림을 예약하지 않는다", async () => {
      const res = await call(me, 'POST', '/api/meals', {
        type: 'DINNER',
        eatenAt: minutesAgo(1).toISOString(),
        skipped: true,
      });
      expect(res.statusCode).toBe(201);
      expect(res.json()).toMatchObject({ notifyAt: null, askPostNow: false });
      expect(await pendingDinner()).toHaveLength(0);
    });

    it('메뉴가 비어 있으면 400', async () => {
      const res = await call(me, 'POST', '/api/meals', {
        type: 'LUNCH',
        eatenAt: minutesAgo(1).toISOString(),
        menu: '  ',
      });
      expect(res.statusCode).toBe(400);
    });
  });

  // ---------- 약 ----------
  describe('약·인슐린', () => {
    const addMeds = async (cookie: string) => {
      const pill = await call(cookie, 'POST', '/api/medications', {
        name: '메트포르민',
        kind: 'PILL',
        morning: true,
        evening: true,
      });
      const ins = await call(cookie, 'POST', '/api/medications', {
        name: '란투스',
        kind: 'INSULIN',
        morning: true,
        evening: false,
        defaultDose: 12,
      });
      return { pill: pill.json().medication.id, ins: ins.json().medication.id };
    };

    it('인슐린은 기본 용량이 있어야 등록된다', async () => {
      const res = await call(me, 'POST', '/api/medications', {
        name: '란투스',
        kind: 'INSULIN',
        morning: true,
        evening: false,
      });
      expect(res.statusCode).toBe(400);
    });

    it('아침 투여를 묶음으로 저장하고, 같은 날 아침은 다시 저장할 수 없다', async () => {
      const { pill, ins } = await addMeds(me);
      const body = {
        slot: 'MORNING',
        takenAt: minutesAgo(1).toISOString(),
        items: [{ medicationId: pill }, { medicationId: ins, dose: 14 }],
      };
      const res = await call(me, 'POST', '/api/medication-logs', body);
      expect(res.statusCode).toBe(201);
      expect(res.json().logs).toHaveLength(2);
      const dup = await call(me, 'POST', '/api/medication-logs', body);
      expect(dup.statusCode).toBe(409);
      expect(dup.json().code).toBe('DUPLICATE_MED_SLOT');
    });

    it('인슐린 용량이 없으면 400, 남의 약이면 400', async () => {
      const { ins } = await addMeds(me);
      const theirs = await addMeds(other);
      const noDose = await call(me, 'POST', '/api/medication-logs', {
        slot: 'MORNING',
        takenAt: minutesAgo(1).toISOString(),
        items: [{ medicationId: ins }],
      });
      expect(noDose.statusCode).toBe(400);
      const foreign = await call(me, 'POST', '/api/medication-logs', {
        slot: 'MORNING',
        takenAt: minutesAgo(1).toISOString(),
        items: [{ medicationId: theirs.pill }],
      });
      expect(foreign.statusCode).toBe(400);
    });

    it('묶음 수정: 체크를 빼면 삭제, 용량 변경 반영 / 묶음 삭제와 되돌리기', async () => {
      const { pill, ins } = await addMeds(me);
      const created = await call(me, 'POST', '/api/medication-logs', {
        slot: 'MORNING',
        takenAt: minutesAgo(10).toISOString(),
        items: [{ medicationId: pill }, { medicationId: ins, dose: 12 }],
      });
      const date = created.json().recordDate;
      const upd = await call(me, 'PUT', `/api/medication-logs/group/${date}/MORNING`, {
        slot: 'MORNING',
        takenAt: minutesAgo(10).toISOString(),
        items: [{ medicationId: ins, dose: 16 }],
      });
      expect(upd.statusCode).toBe(200);
      expect(upd.json().logs).toHaveLength(1);
      expect(upd.json().logs[0].dose).toBe(16);

      const del = await call(me, 'DELETE', `/api/medication-logs/group/${date}/MORNING`);
      const ids = del.json().ids;
      expect(ids).toHaveLength(1);
      const list = await call(me, 'GET', `/api/medication-logs?from=${date}&to=${date}`);
      expect(list.json().logs).toHaveLength(0);
      const back = await call(me, 'POST', '/api/medication-logs/restore', { ids });
      expect(back.json().logs).toHaveLength(1);
    });

    it('약을 지우면 목록에서만 숨고 지난 기록은 남는다', async () => {
      const { pill } = await addMeds(me);
      await call(me, 'POST', '/api/medication-logs', {
        slot: 'EVENING',
        takenAt: minutesAgo(1).toISOString(),
        items: [{ medicationId: pill }],
      });
      await call(me, 'DELETE', `/api/medications/${pill}`);
      const meds = await call(me, 'GET', '/api/medications');
      expect(meds.json().medications.map((m: { id: number }) => m.id)).not.toContain(pill);
      const logs = await call(me, 'GET', `/api/medication-logs?${range()}`);
      expect(logs.json().logs[0].name).toBe('메트포르민');
    });
  });

  // ---------- 메모 ----------
  it('메모 저장·수정·삭제·되돌리기', async () => {
    const res = await call(me, 'POST', '/api/memos', {
      content: '어지러움',
      tags: ['컨디션'],
      writtenAt: minutesAgo(1).toISOString(),
    });
    expect(res.statusCode).toBe(201);
    const id = res.json().memo.id;
    const upd = await call(me, 'PATCH', `/api/memos/${id}`, {
      content: '어지러움 조금',
      tags: [],
      writtenAt: minutesAgo(1).toISOString(),
    });
    expect(upd.json().memo.content).toBe('어지러움 조금');
    await call(me, 'DELETE', `/api/memos/${id}`);
    expect((await call(me, 'GET', `/api/memos?${range()}`)).json().memos).toHaveLength(0);
    await call(me, 'POST', `/api/memos/${id}/restore`);
    expect((await call(me, 'GET', `/api/memos?${range()}`)).json().memos).toHaveLength(1);
    expect((await call(other, 'GET', `/api/memos/${id}`)).statusCode).toBe(404);
  });

  // ---------- 홈·목록 ----------
  it('/api/today는 기본 항목 상태와 N / 8을 준다', async () => {
    await call(me, 'POST', '/api/glucose', {
      value: 95,
      slot: 'FASTING',
      measuredAt: minutesAgo(1).toISOString(),
    });
    await call(me, 'POST', '/api/meals', {
      type: 'DINNER',
      eatenAt: minutesAgo(1).toISOString(),
      skipped: true,
    });
    const res = await call(me, 'GET', '/api/today');
    expect(res.statusCode).toBe(200);
    const plan = res.json().plan;
    expect(plan.total).toBe(6); // 저녁 안 먹음
    expect(plan.done).toBe(1);
    expect(plan.items.find((i: { key: string }) => i.key === 'FASTING').status).toBe('DONE');
    expect(res.json().readings).toHaveLength(1);
    // 다른 사용자에게는 보이지 않는다
    const theirs = await call(other, 'GET', '/api/today');
    expect(theirs.json().plan.done).toBe(0);
  });

  it('/api/records는 종류로 거르고, 이전 기록이 있는지 알려 준다', async () => {
    await call(me, 'POST', '/api/memos', {
      content: '사흘 전',
      writtenAt: minutesAgo(3 * 24 * 60).toISOString(),
    });
    await call(me, 'POST', '/api/glucose', {
      value: 100,
      slot: 'OTHER',
      measuredAt: minutesAgo(1).toISOString(),
    });
    const t = today();
    const res = await call(me, 'GET', `/api/records?from=${t}&to=${t}&type=glucose`);
    expect(res.json().readings).toHaveLength(1);
    expect(res.json().memos).toHaveLength(0);
    expect(res.json().hasMore).toBe(false); // 혈당은 오늘 것뿐
    const all = await call(me, 'GET', `/api/records?from=${t}&to=${t}&type=all`);
    expect(all.json().hasMore).toBe(true); // 사흘 전 메모
  });
});
