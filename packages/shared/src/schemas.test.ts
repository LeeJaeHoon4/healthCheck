import { describe, expect, it } from 'vitest';
import { MealInput, MedicationInput, measuredAtError } from './schemas';

describe('입력 검증', () => {
  it('메뉴 없는 식사는 안 됨, 안 먹은 저녁은 메뉴 없이 됨', () => {
    const at = new Date().toISOString();
    expect(MealInput.safeParse({ type: 'LUNCH', eatenAt: at, menu: '   ' }).success).toBe(false);
    expect(MealInput.safeParse({ type: 'DINNER', eatenAt: at, skipped: true }).success).toBe(true);
    expect(MealInput.safeParse({ type: 'LUNCH', eatenAt: at, skipped: true }).success).toBe(false);
  });

  it('인슐린은 기본 용량 필수, 아침·저녁 중 하나 이상', () => {
    const base = { name: '인슐린', kind: 'INSULIN', morning: true, evening: false };
    expect(MedicationInput.safeParse(base).success).toBe(false);
    expect(MedicationInput.safeParse({ ...base, defaultDose: 10 }).success).toBe(true);
    expect(MedicationInput.safeParse({ ...base, defaultDose: 10, morning: false }).success).toBe(
      false,
    );
  });

  it('측정 시각: 미래 불가, 7일 전까지', () => {
    const now = new Date('2026-12-04T00:00:00Z');
    expect(measuredAtError(new Date('2026-12-04T00:01:00Z'), now)).toBeNull(); // 2분 오차 허용
    expect(measuredAtError(new Date('2026-12-04T00:10:00Z'), now)).not.toBeNull();
    expect(measuredAtError(new Date('2026-11-27T00:00:00Z'), now)).toBeNull();
    expect(measuredAtError(new Date('2026-11-26T23:59:00Z'), now)).not.toBeNull();
  });
});
