import type { GlucoseSlot, MealType, MedicationKind, MedicationSlot } from './constants';

export const GLUCOSE_SLOT_LABEL: Record<GlucoseSlot, string> = {
  FASTING: '공복',
  LUNCH_POST: '점심 식후',
  DINNER_POST: '저녁 식후',
  OTHER: '기타',
};

export const MEAL_TYPE_LABEL: Record<MealType, string> = {
  BREAKFAST: '아침',
  LUNCH: '점심',
  DINNER: '저녁',
  SNACK: '간식',
};

export const MEDICATION_SLOT_LABEL: Record<MedicationSlot, string> = {
  MORNING: '아침',
  EVENING: '저녁',
};

export const MEDICATION_KIND_LABEL: Record<MedicationKind, string> = {
  PILL: '먹는 약',
  INSULIN: '인슐린',
};
