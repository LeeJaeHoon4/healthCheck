/** 혈당 측정 시점 (기능정의서 공통 규칙) */
export const GLUCOSE_SLOTS = ['FASTING', 'LUNCH_POST', 'DINNER_POST', 'OTHER'] as const;
export type GlucoseSlot = (typeof GLUCOSE_SLOTS)[number];

export const MEAL_TYPES = ['BREAKFAST', 'LUNCH', 'DINNER', 'SNACK'] as const;
export type MealType = (typeof MEAL_TYPES)[number];

export const MEDICATION_KINDS = ['PILL', 'INSULIN'] as const;
export type MedicationKind = (typeof MEDICATION_KINDS)[number];

export const MEDICATION_SLOTS = ['MORNING', 'EVENING'] as const;
export type MedicationSlot = (typeof MEDICATION_SLOTS)[number];

export const USER_ROLES = ['ADMIN', 'USER'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const NOTIFICATION_KINDS = [
  'FASTING_MORNING', // 09:30 공복 혈당 · 아침 약 · 아침 메뉴
  'LUNCH_MENU', // 11:30 점심 메뉴
  'LUNCH_POST', // 13:30 점심 식후 2시간
  'DINNER_POST', // 저녁 식사 시각 + 2시간
  'DINNER_MED_MISSING', // 21:00 저녁 약 기록이 없을 때만
] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

export const NOTIFICATION_STATUSES = ['PENDING', 'SENT', 'CANCELED', 'FAILED'] as const;
export type NotificationStatus = (typeof NOTIFICATION_STATUSES)[number];

export const DEFAULT_TIMEZONE = 'Asia/Seoul';

/** 의사 확인 전 기본값. 허용 폭은 '확인 필요' 상태 */
export const DEFAULT_TARGETS = {
  fasting: 80,
  post: 120,
  tolerance: 20,
  hypo: 70,
} as const;

/** 혈당 입력 범위. 범위 밖은 저장 전 확인(SCR-02b) */
export const GLUCOSE_INPUT = { min: 1, max: 999, confirmBelow: 20, confirmAbove: 600 } as const;
