/**
 * 화면과 API가 함께 쓰는 입력 검증 (기능정의서 SCR-02·03·04·11·07)
 */
import { z } from 'zod';
import {
  GLUCOSE_INPUT,
  GLUCOSE_SLOTS,
  MEAL_TYPES,
  MEDICATION_KINDS,
  MEDICATION_SLOTS,
} from './constants';

/** 기기 시계 오차를 고려해 미래 2분까지는 허용 */
export const FUTURE_SKEW_MS = 2 * 60 * 1000;
export const GLUCOSE_MAX_AGE_DAYS = 7;
export const MEMO_MAX = 200;
export const MENU_MAX = 200;
export const NOTE_MAX = 500;
export const DOSE = { min: 1, max: 100 } as const;

const instant = z.coerce.date();
const optionalMemo = z
  .string()
  .trim()
  .max(MEMO_MAX, `메모는 ${MEMO_MAX}자까지 쓸 수 있어요`)
  .nullish()
  .transform((v) => (v ? v : null));

export const GlucoseInput = z.object({
  value: z
    .number()
    .int('정수만 입력할 수 있어요')
    .min(GLUCOSE_INPUT.min)
    .max(GLUCOSE_INPUT.max, `${GLUCOSE_INPUT.max}까지 입력할 수 있어요`),
  slot: z.enum(GLUCOSE_SLOTS),
  measuredAt: instant,
  mealId: z.number().int().positive().nullish(),
  memo: optionalMemo,
  /** 같은 날 같은 시점이 이미 있어도 저장 ('추가로 저장할까요?'에서 예) */
  allowDuplicate: z.boolean().optional(),
});
export type GlucoseInput = z.input<typeof GlucoseInput>;

export const MealInput = z
  .object({
    type: z.enum(MEAL_TYPES),
    eatenAt: instant,
    menu: z.string().trim().max(MENU_MAX, `메뉴는 ${MENU_MAX}자까지 쓸 수 있어요`).default(''),
    skipped: z.boolean().default(false),
  })
  .refine((m) => m.skipped || m.menu.length > 0, {
    message: '메뉴를 입력해 주세요',
    path: ['menu'],
  })
  .refine((m) => !m.skipped || m.type === 'DINNER', {
    message: "'안 먹음'은 저녁만 가능해요",
    path: ['skipped'],
  });
export type MealInput = z.input<typeof MealInput>;

export const MedicationLogInput = z.object({
  slot: z.enum(MEDICATION_SLOTS),
  takenAt: instant,
  items: z
    .array(
      z.object({
        medicationId: z.number().int().positive(),
        dose: z.number().int().min(DOSE.min).max(DOSE.max).nullish(),
      }),
    )
    .min(1, '약을 하나 이상 체크해 주세요'),
  memo: optionalMemo,
});
export type MedicationLogInput = z.input<typeof MedicationLogInput>;

export const MemoInput = z.object({
  content: z
    .string()
    .trim()
    .min(1, '내용을 입력해 주세요')
    .max(NOTE_MAX, `메모는 ${NOTE_MAX}자까지 쓸 수 있어요`),
  tags: z.array(z.string().trim().min(1).max(20)).max(5).default([]),
  writtenAt: instant,
});
export type MemoInput = z.input<typeof MemoInput>;

export const MedicationInput = z
  .object({
    name: z.string().trim().min(1, '이름을 입력해 주세요').max(30, '이름은 30자까지예요'),
    kind: z.enum(MEDICATION_KINDS),
    morning: z.boolean(),
    evening: z.boolean(),
    defaultDose: z.number().int().min(DOSE.min).max(DOSE.max).nullish(),
  })
  .refine((m) => m.morning || m.evening, {
    message: '아침·저녁 중 하나 이상 골라 주세요',
    path: ['morning'],
  })
  .refine((m) => m.kind !== 'INSULIN' || m.defaultDose != null, {
    message: '인슐린은 기본 용량이 필요해요',
    path: ['defaultDose'],
  });
export type MedicationInput = z.input<typeof MedicationInput>;

/** 미래 시각이면 오류 메시지, 아니면 null */
export function futureError(at: Date, now: Date = new Date()): string | null {
  return at.getTime() > now.getTime() + FUTURE_SKEW_MS ? '미래 시각은 저장할 수 없어요' : null;
}

/** 혈당 측정 시각 검사: 미래 불가, 최대 7일 전까지 */
export function measuredAtError(at: Date, now: Date = new Date()): string | null {
  const f = futureError(at, now);
  if (f) return f;
  if (now.getTime() - at.getTime() > GLUCOSE_MAX_AGE_DAYS * 24 * 60 * 60 * 1000) {
    return `측정 시각은 ${GLUCOSE_MAX_AGE_DAYS}일 전까지만 입력할 수 있어요`;
  }
  return null;
}
