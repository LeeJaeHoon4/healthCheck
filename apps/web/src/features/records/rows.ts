import {
  GLUCOSE_SLOT_LABEL,
  judge,
  MEAL_TYPE_LABEL,
  MEDICATION_SLOT_LABEL,
  type MedicationSlot,
  type Targets,
} from '@hc/shared';
import { hm } from '../../lib/datetime';
import type { Meal, MedLog, RecordSet } from '../../lib/records';

export type RowKind = 'glucose' | 'meal' | 'med' | 'memo';

export interface RecordRowData {
  key: string;
  at: string;
  date: string;
  kind: RowKind;
  title: string;
  sub?: string;
  value?: { text: string; tone: 'HIGH' | 'LOW' | 'OK' };
  to: string;
}

/** 약 기록을 (날짜, 아침·저녁) 묶음으로 */
export function groupMedLogs(logs: MedLog[]) {
  const groups = new Map<string, MedLog[]>();
  for (const l of logs) {
    const k = `${l.recordDate}|${l.slot}`;
    groups.set(k, [...(groups.get(k) ?? []), l]);
  }
  return [...groups.values()].map((g) => ({
    date: g[0]!.recordDate,
    slot: g[0]!.slot as MedicationSlot,
    at: g[0]!.takenAt,
    logs: g,
  }));
}

export const medSummary = (logs: MedLog[]) =>
  logs.map((l) => (l.dose ? `${l.name} ${l.dose}단위` : l.name)).join(', ');

const mealSub = (m: Meal) => (m.skipped ? '안 먹음' : m.menu);

/** 화면에 그릴 한 줄씩으로 바꾼다 (SCR-01 타임라인의 추가 기록, SCR-05 목록) */
export function toRows(data: RecordSet, targets: Targets | null): RecordRowData[] {
  const mealById = new Map(data.meals.map((m) => [m.id, m]));
  const rows: RecordRowData[] = [];
  for (const r of data.readings) {
    const meal = r.mealId ? mealById.get(r.mealId) : undefined;
    rows.push({
      key: `g${r.id}`,
      at: r.measuredAt,
      date: r.recordDate,
      kind: 'glucose',
      title: `${GLUCOSE_SLOT_LABEL[r.slot]} 혈당`,
      sub:
        [meal && `${MEAL_TYPE_LABEL[meal.type]} ${hm(meal.eatenAt)} 식사`, r.memo]
          .filter(Boolean)
          .join(' · ') || undefined,
      value: { text: String(r.value), tone: targets ? judge(r.value, r.slot, targets) : 'OK' },
      to: `/edit/glucose/${r.id}`,
    });
  }
  for (const m of data.meals) {
    rows.push({
      key: `m${m.id}`,
      at: m.eatenAt,
      date: m.recordDate,
      kind: 'meal',
      title: `${MEAL_TYPE_LABEL[m.type]} 메뉴`,
      sub: mealSub(m),
      to: `/edit/meal/${m.id}`,
    });
  }
  for (const g of groupMedLogs(data.medLogs)) {
    rows.push({
      key: `d${g.date}${g.slot}`,
      at: g.at,
      date: g.date,
      kind: 'med',
      title: `${MEDICATION_SLOT_LABEL[g.slot]} 약·인슐린`,
      sub: medSummary(g.logs),
      to: `/edit/meds/${g.date}/${g.slot}`,
    });
  }
  for (const n of data.memos) {
    rows.push({
      key: `n${n.id}`,
      at: n.writtenAt,
      date: n.recordDate,
      kind: 'memo',
      title: n.tags.length ? `메모 · ${n.tags.join(', ')}` : '메모',
      sub: n.content,
      to: `/edit/memo/${n.id}`,
    });
  }
  return rows;
}
