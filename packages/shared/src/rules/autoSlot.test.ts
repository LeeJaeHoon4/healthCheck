import { describe, expect, it } from 'vitest';
import { autoSlot, defaultMealType, defaultMedicationSlot, glucoseRecordDate } from './autoSlot';
import { addDays, formatDateKo, formatHM, localDate } from './time';

const TZ = 'Asia/Seoul';
/** 서울 시각 → Date */
const kst = (s: string) => new Date(`${s}+09:00`);

describe('autoSlot', () => {
  const base = { timeZone: TZ, meals: [], hasFastingToday: false };

  it('알림이 지정한 값이 가장 우선', () => {
    expect(
      autoSlot({
        ...base,
        now: kst('2026-12-04T08:00:00'),
        fromNotification: { slot: 'LUNCH_POST', mealId: 9 },
      }),
    ).toEqual({ slot: 'LUNCH_POST', mealId: 9 });
  });

  it('점심 90~180분 뒤면 점심 식후 + 그 식사', () => {
    const meals = [
      { id: 1, type: 'LUNCH' as const, eatenAt: kst('2026-12-04T12:00:00'), skipped: false },
    ];
    expect(autoSlot({ ...base, meals, now: kst('2026-12-04T13:30:00') })).toEqual({
      slot: 'LUNCH_POST',
      mealId: 1,
    });
    // 경계: 정확히 90분, 180분
    expect(autoSlot({ ...base, meals, now: kst('2026-12-04T13:30:00') }).slot).toBe('LUNCH_POST');
    expect(autoSlot({ ...base, meals, now: kst('2026-12-04T15:00:00') }).slot).toBe('LUNCH_POST');
    // 89분, 181분은 아님
    expect(autoSlot({ ...base, meals, now: kst('2026-12-04T13:29:00') }).slot).toBe('OTHER');
    expect(autoSlot({ ...base, meals, now: kst('2026-12-04T15:01:00') }).slot).toBe('OTHER');
  });

  it('자정 넘긴 저녁 식후도 그 저녁과 연결', () => {
    const meals = [
      { id: 2, type: 'DINNER' as const, eatenAt: kst('2026-12-04T22:30:00'), skipped: false },
    ];
    expect(autoSlot({ ...base, meals, now: kst('2026-12-05T00:40:00') })).toEqual({
      slot: 'DINNER_POST',
      mealId: 2,
    });
  });

  it('아침·간식·안 먹은 저녁은 식후 연결 대상이 아님', () => {
    const meals = [
      { id: 3, type: 'BREAKFAST' as const, eatenAt: kst('2026-12-04T08:00:00'), skipped: false },
      { id: 4, type: 'SNACK' as const, eatenAt: kst('2026-12-04T08:00:00'), skipped: false },
      { id: 5, type: 'DINNER' as const, eatenAt: kst('2026-12-04T08:00:00'), skipped: true },
    ];
    expect(autoSlot({ ...base, meals, now: kst('2026-12-04T10:00:00') }).slot).toBe('FASTING');
  });

  it('04:00~11:30에 오늘 공복이 없으면 공복', () => {
    expect(autoSlot({ ...base, now: kst('2026-12-04T04:00:00') }).slot).toBe('FASTING');
    expect(autoSlot({ ...base, now: kst('2026-12-04T11:30:00') }).slot).toBe('FASTING');
    expect(autoSlot({ ...base, now: kst('2026-12-04T03:59:00') }).slot).toBe('OTHER');
    expect(autoSlot({ ...base, now: kst('2026-12-04T11:31:00') }).slot).toBe('OTHER');
    expect(autoSlot({ ...base, hasFastingToday: true, now: kst('2026-12-04T09:30:00') }).slot).toBe(
      'OTHER',
    );
  });
});

describe('기본값', () => {
  it('식사 구분: ~10:59 아침, ~16:59 점심, 이후 저녁', () => {
    expect(defaultMealType(kst('2026-12-04T10:59:00'), TZ)).toBe('BREAKFAST');
    expect(defaultMealType(kst('2026-12-04T11:00:00'), TZ)).toBe('LUNCH');
    expect(defaultMealType(kst('2026-12-04T16:59:00'), TZ)).toBe('LUNCH');
    expect(defaultMealType(kst('2026-12-04T17:00:00'), TZ)).toBe('DINNER');
  });

  it('투여 구분: 15시 전 아침', () => {
    expect(defaultMedicationSlot(kst('2026-12-04T14:59:00'), TZ)).toBe('MORNING');
    expect(defaultMedicationSlot(kst('2026-12-04T15:00:00'), TZ)).toBe('EVENING');
  });
});

describe('기록 날짜', () => {
  it('연결된 식사가 있으면 식사 날짜, 없으면 측정 시각 날짜', () => {
    const at = kst('2026-12-05T00:40:00');
    expect(glucoseRecordDate(at, TZ, { recordDate: '2026-12-04' })).toBe('2026-12-04');
    expect(glucoseRecordDate(at, TZ, null)).toBe('2026-12-05');
  });

  it('UTC 자정 전후를 사용자 시간대로 계산', () => {
    // UTC 15:30 = 서울 다음날 00:30
    expect(localDate(new Date('2026-12-04T15:30:00Z'), TZ)).toBe('2026-12-05');
    expect(localDate(new Date('2026-12-04T15:30:00Z'), 'UTC')).toBe('2026-12-04');
  });
});

describe('표시', () => {
  it('날짜·시각 형식', () => {
    expect(formatDateKo('2026-12-04')).toBe('12월 4일 (금)');
    expect(formatHM(kst('2026-12-04T07:05:00'), TZ)).toBe('07:05');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });
});

describe('zonedInstant', () => {
  it('사용자 시간대 시각을 실제 시각으로', async () => {
    const { zonedInstant } = await import('./time');
    expect(zonedInstant('2026-12-04', 570, 'Asia/Seoul').toISOString()).toBe(
      '2026-12-04T00:30:00.000Z',
    );
    expect(zonedInstant('2026-07-01', 570, 'America/New_York').toISOString()).toBe(
      '2026-07-01T13:30:00.000Z',
    );
    expect(zonedInstant('2026-12-01', 570, 'America/New_York').toISOString()).toBe(
      '2026-12-01T14:30:00.000Z',
    );
  });
});
