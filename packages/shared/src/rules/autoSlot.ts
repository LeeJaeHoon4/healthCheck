import type { GlucoseSlot, MealType, MedicationSlot } from '../constants';
import { localDate, localMinutes } from './time';

export interface MealLike {
  id: number;
  type: MealType;
  eatenAt: Date;
  skipped: boolean;
}

export interface AutoSlotInput {
  now: Date;
  timeZone: string;
  /** 최근 식사들 (삭제되지 않은 것) */
  meals: MealLike[];
  /** 오늘 공복 기록이 이미 있는지 */
  hasFastingToday: boolean;
  /** 알림을 눌러 들어왔을 때 알림이 지정한 값 */
  fromNotification?: { slot: GlucoseSlot; mealId: number | null };
}

export interface AutoSlotResult {
  slot: GlucoseSlot;
  mealId: number | null;
}

/** 식후 2시간 자동 연결 범위(분) */
export const POST_MEAL_WINDOW = { from: 90, to: 180 } as const;
/** 공복 자동 선택 시간대 04:00~11:30 */
export const FASTING_WINDOW = { from: 4 * 60, to: 11 * 60 + 30 } as const;

/**
 * 혈당 입력 화면의 측정 시점 자동 선택 (기능정의서 '측정 시점 자동 선택').
 * 1) 알림이 지정 → 2) 90~180분 전 점심·저녁 → 3) 04:00~11:30이고 오늘 공복 없음 → 4) 기타
 */
export function autoSlot(input: AutoSlotInput): AutoSlotResult {
  if (input.fromNotification) return input.fromNotification;

  const nowMs = input.now.getTime();
  const candidates = input.meals
    .filter((m) => !m.skipped && (m.type === 'LUNCH' || m.type === 'DINNER'))
    .map((m) => ({ m, ago: (nowMs - m.eatenAt.getTime()) / 60000 }))
    .filter(({ ago }) => ago >= POST_MEAL_WINDOW.from && ago <= POST_MEAL_WINDOW.to)
    // 가장 최근 식사 우선
    .sort((a, b) => a.ago - b.ago);
  const hit = candidates[0];
  if (hit) {
    return { slot: hit.m.type === 'LUNCH' ? 'LUNCH_POST' : 'DINNER_POST', mealId: hit.m.id };
  }

  const minutes = localMinutes(input.now, input.timeZone);
  if (minutes >= FASTING_WINDOW.from && minutes <= FASTING_WINDOW.to && !input.hasFastingToday) {
    return { slot: 'FASTING', mealId: null };
  }
  return { slot: 'OTHER', mealId: null };
}

/** 식사 구분 기본값: ~10:59 아침, ~16:59 점심, 이후 저녁 */
export function defaultMealType(now: Date, timeZone: string): Exclude<MealType, 'SNACK'> {
  const m = localMinutes(now, timeZone);
  if (m < 11 * 60) return 'BREAKFAST';
  if (m < 17 * 60) return 'LUNCH';
  return 'DINNER';
}

/** 투여 구분 기본값: 15시 전이면 아침, 이후 저녁 */
export function defaultMedicationSlot(now: Date, timeZone: string): MedicationSlot {
  return localMinutes(now, timeZone) < 15 * 60 ? 'MORNING' : 'EVENING';
}

/** 식후 시점에 맞는 식사 구분 */
export function mealTypeForSlot(slot: GlucoseSlot): MealType | null {
  if (slot === 'LUNCH_POST') return 'LUNCH';
  if (slot === 'DINNER_POST') return 'DINNER';
  return null;
}

/**
 * 혈당 기록이 속한 날짜: 연결된 식사가 있으면 그 식사의 날짜, 없으면 측정 시각의 날짜.
 * 자정을 넘겨 잰 저녁 식후 혈당도 전날 기록이 된다.
 */
export function glucoseRecordDate(
  measuredAt: Date,
  timeZone: string,
  meal: { recordDate: string } | null,
): string {
  return meal ? meal.recordDate : localDate(measuredAt, timeZone);
}
