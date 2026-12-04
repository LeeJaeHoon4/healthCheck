import { describe, expect, it } from 'vitest';
import { dayPlan, type PlanRecords } from './dailyPlan';

const TZ = 'Asia/Seoul';
const kst = (s: string) => new Date(`${s}+09:00`);
const times = { fasting: 570, lunchMenu: 690, lunchPost: 810, dinnerMed: 1260 };
const none: PlanRecords = {
  fasting: false,
  morningMed: false,
  breakfast: false,
  lunch: false,
  lunchPost: false,
  eveningMed: false,
  dinner: null,
  dinnerPost: false,
};

const statuses = (p: ReturnType<typeof dayPlan>) =>
  Object.fromEntries(p.items.map((i) => [i.key, i.status]));

describe('dayPlan', () => {
  it('아침 8시에는 모두 예정, 다음 할 일은 공복 혈당', () => {
    const p = dayPlan({
      date: '2026-12-04',
      now: kst('2026-12-04T08:00:00'),
      timeZone: TZ,
      times,
      records: none,
    });
    expect(p.total).toBe(8);
    expect(p.done).toBe(0);
    expect(p.items.every((i) => i.status === 'UPCOMING')).toBe(true);
    expect(p.next?.key).toBe('FASTING');
  });

  it('예정 시각이 지나면 놓침', () => {
    const p = dayPlan({
      date: '2026-12-04',
      now: kst('2026-12-04T12:00:00'),
      timeZone: TZ,
      times,
      records: { ...none, fasting: true, morningMed: true },
    });
    const s = statuses(p);
    expect(s.FASTING).toBe('DONE');
    expect(s.BREAKFAST).toBe('MISSED');
    expect(s.LUNCH).toBe('MISSED'); // 11:30 지남
    expect(s.LUNCH_POST).toBe('UPCOMING');
    expect(p.next?.key).toBe('BREAKFAST');
    expect(p.done).toBe(2);
  });

  it('저녁 식후는 저녁 식사 + 2시간이 예정 시각', () => {
    const records = {
      ...none,
      dinner: { skipped: false, eatenAt: kst('2026-12-04T19:40:00') },
    };
    const before = dayPlan({
      date: '2026-12-04',
      now: kst('2026-12-04T21:00:00'),
      timeZone: TZ,
      times,
      records,
    });
    const post = before.items.find((i) => i.key === 'DINNER_POST')!;
    expect(post).toEqual({ key: 'DINNER_POST', status: 'UPCOMING', due: '21:40' });
    const after = dayPlan({
      date: '2026-12-04',
      now: kst('2026-12-04T21:41:00'),
      timeZone: TZ,
      times,
      records,
    });
    expect(after.items.find((i) => i.key === 'DINNER_POST')!.status).toBe('MISSED');
  });

  it("저녁 '안 먹음'이면 저녁 메뉴·저녁 식후는 해당 없음, 6개 중", () => {
    const p = dayPlan({
      date: '2026-12-04',
      now: kst('2026-12-04T22:00:00'),
      timeZone: TZ,
      times,
      records: { ...none, dinner: { skipped: true, eatenAt: kst('2026-12-04T19:00:00') } },
    });
    const s = statuses(p);
    expect(s.DINNER).toBe('NA');
    expect(s.DINNER_POST).toBe('NA');
    expect(p.total).toBe(6);
  });

  it('지난 날은 안 한 항목이 모두 놓침, 모두 하면 다음 할 일 없음', () => {
    const past = dayPlan({
      date: '2026-12-03',
      now: kst('2026-12-04T08:00:00'),
      timeZone: TZ,
      times,
      records: none,
    });
    expect(past.items.every((i) => i.status === 'MISSED')).toBe(true);
    const all = dayPlan({
      date: '2026-12-04',
      now: kst('2026-12-04T23:00:00'),
      timeZone: TZ,
      times,
      records: {
        fasting: true,
        morningMed: true,
        breakfast: true,
        lunch: true,
        lunchPost: true,
        eveningMed: true,
        dinner: { skipped: false, eatenAt: kst('2026-12-04T19:00:00') },
        dinnerPost: true,
      },
    });
    expect(all.done).toBe(8);
    expect(all.next).toBeNull();
  });
});
