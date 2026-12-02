import type { GlucoseSlot } from '../constants';
import { GLUCOSE_INPUT } from '../constants';

export interface Targets {
  fasting: number;
  post: number;
  tolerance: number;
  hypo: number;
}

export type Judgement = 'HIGH' | 'LOW' | 'OK';

/**
 * 고혈당·저혈당 판정 (기능정의서 공통 규칙).
 * - 저혈당: hypo 미만
 * - 고혈당: 공복은 공복 목표 + 허용 폭 초과, 식후·기타는 식후 목표 + 허용 폭 초과
 */
export function judge(value: number, slot: GlucoseSlot, t: Targets): Judgement {
  if (value < t.hypo) return 'LOW';
  const target = slot === 'FASTING' ? t.fasting : t.post;
  if (value > target + t.tolerance) return 'HIGH';
  return 'OK';
}

/**
 * 목표 달성 여부 (리포트 '목표 달성 비율').
 * - 공복: (목표 − 허용 폭) ~ (목표 + 허용 폭)
 * - 식후: 저혈당 기준 ~ (목표 + 허용 폭)
 */
export function inTarget(value: number, slot: GlucoseSlot, t: Targets): boolean {
  if (slot === 'FASTING') {
    return value >= t.fasting - t.tolerance && value <= t.fasting + t.tolerance;
  }
  return value >= t.hypo && value <= t.post + t.tolerance;
}

/** 저장 전에 '입력한 값이 맞나요?'(SCR-02b)를 띄워야 하는지 */
export function needsRangeConfirm(value: number): boolean {
  return value < GLUCOSE_INPUT.confirmBelow || value > GLUCOSE_INPUT.confirmAbove;
}
