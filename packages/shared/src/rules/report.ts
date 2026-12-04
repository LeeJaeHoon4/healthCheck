/**
 * 진료용 리포트 계산 (기능정의서 SCR-06).
 * 같은 날 같은 시점에 측정이 여럿이면 평균·비율에는 모두 넣고, 그래프·일지에는 먼저 잰 값을 쓴다.
 */
import type { GlucoseSlot, MealType, MedicationSlot } from '../constants';
import { addDays, localDate, localMinutes } from './time';
import { inTarget, judge, type Targets } from './judge';

export const REPORT_SLOTS = ['FASTING', 'LUNCH_POST', 'DINNER_POST'] as const;
export type ReportSlot = (typeof REPORT_SLOTS)[number];

export interface ReportInput {
  from: string;
  to: string;
  now: Date;
  timeZone: string;
  targets: Targets;
  /** 하루 중 분: 공복(09:30), 점심 식후(13:30), 저녁 약(21:00) 예정 시각 */
  times: { fasting: number; lunchPost: number; dinnerMed: number };
  readings: { slot: GlucoseSlot; value: number; recordDate: string; measuredAt: Date }[];
  meals: { type: MealType; recordDate: string; skipped: boolean; menu: string; eatenAt: Date }[];
  medLogs: { medicationId: number; slot: MedicationSlot; recordDate: string }[];
  /** 지금 쓰는 약 (복용률의 예정 수) */
  medications: { id: number; morning: boolean; evening: boolean }[];
}

export interface SlotStat {
  avg: number | null;
  min: number | null;
  max: number | null;
  n: number;
}

export interface JournalRow {
  date: string;
  FASTING: number | null;
  LUNCH_POST: number | null;
  DINNER_POST: number | null;
  breakfastMenu: string | null;
  lunchMenu: string | null;
  dinnerMenu: string | null;
  dinnerSkipped: boolean;
}

export interface Report {
  from: string;
  /** 오늘보다 뒤면 오늘로 줄인다 */
  to: string;
  days: number;
  slots: Record<ReportSlot, SlotStat>;
  /** 목표 범위 안 비율 (0~1). 측정이 없으면 null */
  inTargetRate: number | null;
  measured: number;
  expected: number;
  high: number;
  low: number;
  /** 날짜순(오래된 것 먼저), 그래프용 */
  series: JournalRow[];
  /** 최신순, 일지 표용 */
  journal: JournalRow[];
  /** 투여 기록 / 예정. 약이 없으면 null */
  adherence: { taken: number; expected: number; rate: number | null } | null;
  hasData: boolean;
}

const isReportSlot = (s: GlucoseSlot): s is ReportSlot => s !== 'OTHER';

export function buildReport(input: ReportInput): Report {
  const { now, timeZone, targets, times } = input;
  const today = localDate(now, timeZone);
  const to = input.to > today ? today : input.to;
  const from = input.from;
  const nowMin = localMinutes(now, timeZone);

  const dates: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) dates.push(d);

  const inRange = (d: string) => d >= from && d <= to;
  const readings = input.readings
    .filter((r) => inRange(r.recordDate))
    .sort((a, b) => a.measuredAt.getTime() - b.measuredAt.getTime());
  const meals = input.meals.filter((m) => inRange(m.recordDate));

  // ---------- 시점별 통계 ----------
  const slots = {} as Record<ReportSlot, SlotStat>;
  for (const s of REPORT_SLOTS) {
    const vals = readings.filter((r) => r.slot === s).map((r) => r.value);
    slots[s] = vals.length
      ? {
          avg: Math.round(vals.reduce((a, b) => a + b, 0) / vals.length),
          min: Math.min(...vals),
          max: Math.max(...vals),
          n: vals.length,
        }
      : { avg: null, min: null, max: null, n: 0 };
  }

  const counted = readings.filter((r) => isReportSlot(r.slot));
  const inTargetN = counted.filter((r) => inTarget(r.value, r.slot, targets)).length;
  const high = counted.filter((r) => judge(r.value, r.slot, targets) === 'HIGH').length;
  const low = counted.filter((r) => judge(r.value, r.slot, targets) === 'LOW').length;

  // ---------- 날짜별 (먼저 잰 값) ----------
  const rows = new Map<string, JournalRow>();
  for (const d of dates) {
    rows.set(d, {
      date: d,
      FASTING: null,
      LUNCH_POST: null,
      DINNER_POST: null,
      breakfastMenu: null,
      lunchMenu: null,
      dinnerMenu: null,
      dinnerSkipped: false,
    });
  }
  for (const r of counted) {
    const row = rows.get(r.recordDate);
    if (row && row[r.slot as ReportSlot] == null) row[r.slot as ReportSlot] = r.value;
  }
  for (const m of meals) {
    const row = rows.get(m.recordDate);
    if (!row) continue;
    if (m.type === 'BREAKFAST') row.breakfastMenu = m.menu || null;
    if (m.type === 'LUNCH') row.lunchMenu = m.menu || null;
    if (m.type === 'DINNER') {
      row.dinnerSkipped = m.skipped;
      row.dinnerMenu = m.skipped ? null : m.menu || null;
    }
  }

  // ---------- 측정 횟수: 기록한 (날짜, 시점) / 예정 ----------
  const measuredKeys = new Set(counted.map((r) => `${r.recordDate}|${r.slot}`));
  let expected = 0;
  for (const d of dates) {
    const dinner = meals.find((m) => m.recordDate === d && m.type === 'DINNER');
    const has = (s: ReportSlot) => measuredKeys.has(`${d}|${s}`);
    if (d < today) {
      expected += dinner?.skipped ? 2 : 3;
      continue;
    }
    // 오늘: 아직 시각이 안 된 측정은 빼고
    if (has('FASTING') || nowMin >= times.fasting) expected++;
    if (has('LUNCH_POST') || nowMin >= times.lunchPost) expected++;
    if (!dinner?.skipped) {
      const due = dinner && now.getTime() >= dinner.eatenAt.getTime() + 2 * 3600000;
      if (has('DINNER_POST') || due) expected++;
    }
  }

  // ---------- 복용률: 약별 투여 ----------
  let adherence: Report['adherence'] = null;
  const morningMeds = input.medications.filter((m) => m.morning);
  const eveningMeds = input.medications.filter((m) => m.evening);
  if (morningMeds.length + eveningMeds.length > 0) {
    const taken = new Set(
      input.medLogs
        .filter((l) => inRange(l.recordDate))
        .map((l) => `${l.recordDate}|${l.slot}|${l.medicationId}`),
    );
    let exp = 0;
    let got = 0;
    for (const d of dates) {
      for (const [slot, list, dueMin] of [
        ['MORNING', morningMeds, times.fasting],
        ['EVENING', eveningMeds, times.dinnerMed],
      ] as const) {
        for (const m of list) {
          const k = `${d}|${slot}|${m.id}`;
          const done = taken.has(k);
          if (d === today && !done && nowMin < dueMin) continue;
          exp++;
          if (done) got++;
        }
      }
    }
    adherence = { taken: got, expected: exp, rate: exp ? got / exp : null };
  }

  const series = [...rows.values()];
  return {
    from,
    to,
    days: dates.length,
    slots,
    inTargetRate: counted.length ? inTargetN / counted.length : null,
    measured: measuredKeys.size,
    expected,
    high,
    low,
    series,
    journal: [...series].reverse(),
    adherence,
    hasData: counted.length > 0,
  };
}
