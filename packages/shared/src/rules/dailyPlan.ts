/**
 * 하루 기본 항목 8개와 상태 (기능정의서 SCR-01 홈).
 * 공복 혈당, 아침 약·인슐린, 아침 메뉴, 점심 메뉴, 점심 식후 혈당,
 * 저녁 약·인슐린, 저녁 메뉴, 저녁 식후 혈당.
 */
import { localDate, localMinutes } from './time';

export const PLAN_KEYS = [
  'FASTING',
  'MORNING_MED',
  'BREAKFAST',
  'LUNCH',
  'LUNCH_POST',
  'EVENING_MED',
  'DINNER',
  'DINNER_POST',
] as const;
export type PlanKey = (typeof PLAN_KEYS)[number];

export const PLAN_LABEL: Record<PlanKey, string> = {
  FASTING: '공복 혈당',
  MORNING_MED: '아침 약·인슐린',
  BREAKFAST: '아침 메뉴',
  LUNCH: '점심 메뉴',
  LUNCH_POST: '점심 식후 혈당',
  EVENING_MED: '저녁 약·인슐린',
  DINNER: '저녁 메뉴',
  DINNER_POST: '저녁 식후 혈당',
};

/** DONE 기록함 · MISSED 예정 시각이 지남 · UPCOMING 아직 · NA 해당 없음(저녁 안 먹음) */
export type PlanStatus = 'DONE' | 'MISSED' | 'UPCOMING' | 'NA';

export interface PlanTimes {
  /** 하루 중 분. 09:30 → 570 */
  fasting: number;
  lunchMenu: number;
  lunchPost: number;
  dinnerMed: number;
}

export interface PlanRecords {
  fasting: boolean;
  morningMed: boolean;
  breakfast: boolean;
  lunch: boolean;
  lunchPost: boolean;
  eveningMed: boolean;
  dinner: { skipped: boolean; eatenAt: Date } | null;
  dinnerPost: boolean;
}

export interface PlanItem {
  key: PlanKey;
  status: PlanStatus;
  /** 예정 시각 (사용자 시간대 'HH:mm'). 저녁 식후는 저녁 식사 + 2시간, 저녁 전이면 null */
  due: string | null;
}

export interface DayPlan {
  items: PlanItem[];
  done: number;
  /** 해당 없음을 뺀 개수 (보통 8, 저녁 안 먹은 날 6) */
  total: number;
  /** 아직 하지 않은 항목 중 가장 이른 것 */
  next: PlanItem | null;
}

const POST_MEAL_MIN = 120;

export function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

export function minutesToHM(min: number): string {
  const m = ((min % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

export function dayPlan(input: {
  date: string;
  now: Date;
  timeZone: string;
  times: PlanTimes;
  records: PlanRecords;
}): DayPlan {
  const { date, now, timeZone, times, records: r } = input;
  const today = localDate(now, timeZone);
  const nowMin = localMinutes(now, timeZone);
  const dinnerSkipped = r.dinner?.skipped === true;

  const statusOf = (done: boolean, dueMin: number | null, dueAt?: Date): PlanStatus => {
    if (done) return 'DONE';
    if (date < today) return 'MISSED';
    if (date > today) return 'UPCOMING';
    if (dueAt) return now.getTime() > dueAt.getTime() ? 'MISSED' : 'UPCOMING';
    if (dueMin == null) return 'UPCOMING';
    return nowMin > dueMin ? 'MISSED' : 'UPCOMING';
  };

  const item = (key: PlanKey, done: boolean, dueMin: number | null): PlanItem => ({
    key,
    status: statusOf(done, dueMin),
    due: dueMin == null ? null : minutesToHM(dueMin),
  });

  let dinnerPost: PlanItem;
  if (dinnerSkipped) {
    dinnerPost = { key: 'DINNER_POST', status: 'NA', due: null };
  } else if (r.dinner) {
    const dueAt = new Date(r.dinner.eatenAt.getTime() + POST_MEAL_MIN * 60000);
    dinnerPost = {
      key: 'DINNER_POST',
      status: statusOf(r.dinnerPost, null, dueAt),
      due: minutesToHM(localMinutes(dueAt, timeZone)),
    };
  } else {
    dinnerPost = { key: 'DINNER_POST', status: statusOf(r.dinnerPost, null), due: null };
    // 지난 날이 아니면 저녁을 먹기 전까지는 '예정'
  }

  const items: PlanItem[] = [
    item('FASTING', r.fasting, times.fasting),
    item('MORNING_MED', r.morningMed, times.fasting),
    item('BREAKFAST', r.breakfast, times.fasting),
    item('LUNCH', r.lunch, times.lunchMenu),
    item('LUNCH_POST', r.lunchPost, times.lunchPost),
    item('EVENING_MED', r.eveningMed, times.dinnerMed),
    dinnerSkipped
      ? { key: 'DINNER', status: 'NA', due: null }
      : item('DINNER', r.dinner != null, times.dinnerMed),
    dinnerPost,
  ];

  const counted = items.filter((i) => i.status !== 'NA');
  return {
    items,
    done: counted.filter((i) => i.status === 'DONE').length,
    total: counted.length,
    next: counted.find((i) => i.status === 'MISSED' || i.status === 'UPCOMING') ?? null,
  };
}
