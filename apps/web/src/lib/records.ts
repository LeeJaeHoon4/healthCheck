import type {
  DayPlan,
  GlucoseInput,
  GlucoseSlot,
  Judgement,
  MealInput,
  MealType,
  MedicationInput,
  MedicationKind,
  MedicationLogInput,
  MedicationSlot,
  MemoInput,
  Targets,
} from '@hc/shared';
import { addDays, localDate } from '@hc/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './api';
import { useMe } from './auth';

// ---------- 타입 (API 응답) ----------
export interface Reading {
  id: number;
  value: number;
  slot: GlucoseSlot;
  measuredAt: string;
  mealId: number | null;
  recordDate: string;
  memo: string | null;
}
export interface Meal {
  id: number;
  type: MealType;
  eatenAt: string;
  menu: string;
  skipped: boolean;
  recordDate: string;
}
export interface Medication {
  id: number;
  name: string;
  kind: MedicationKind;
  morning: boolean;
  evening: boolean;
  defaultDose: number | null;
}
export interface MedLog {
  id: number;
  medicationId: number;
  name: string;
  kind: MedicationKind;
  slot: MedicationSlot;
  takenAt: string;
  dose: number | null;
  recordDate: string;
  memo: string | null;
}
export interface Memo {
  id: number;
  content: string;
  tags: string[];
  writtenAt: string;
  recordDate: string;
}
export interface Settings {
  targetFasting: number;
  targetPost: number;
  tolerance: number;
  hypoThreshold: number;
  alarmFastingAt: string;
  alarmFastingOn: boolean;
  alarmLunchMenuAt: string;
  alarmLunchMenuOn: boolean;
  alarmLunchPostAt: string;
  alarmLunchPostOn: boolean;
  alarmDinnerPostOn: boolean;
  alarmDinnerMedAt: string;
  alarmDinnerMedOn: boolean;
}

export interface RecordSet {
  readings: Reading[];
  meals: Meal[];
  medLogs: MedLog[];
  memos: Memo[];
}

export interface TodayData extends RecordSet {
  date: string;
  plan: DayPlan;
  targets: Targets;
}

export function useTodayData() {
  return useQuery({
    queryKey: ['today'],
    queryFn: () => api<TodayData>('/api/today'),
    refetchInterval: 60_000,
  });
}

/** 기록이 바뀌면 다시 불러올 쿼리들 */
export const RECORD_KEYS = [
  'glucose',
  'meals',
  'medlogs',
  'memos',
  'today',
  'records',
  'report',
] as const;

export function useInvalidateRecords() {
  const qc = useQueryClient();
  return () => Promise.all(RECORD_KEYS.map((k) => qc.invalidateQueries({ queryKey: [k] })));
}

/** 사용자 시간대 기준 오늘 */
export function useToday() {
  const tz = useMe().data?.timezone ?? 'Asia/Seoul';
  return { today: localDate(new Date(), tz), timeZone: tz };
}

const q = (from: string, to: string) => `from=${from}&to=${to}`;

export function useReadings(from: string, to: string) {
  return useQuery({
    queryKey: ['glucose', from, to],
    queryFn: () => api<{ readings: Reading[] }>(`/api/glucose?${q(from, to)}`),
    select: (d) => d.readings,
  });
}
export function useMeals(from: string, to: string) {
  return useQuery({
    queryKey: ['meals', from, to],
    queryFn: () => api<{ meals: Meal[] }>(`/api/meals?${q(from, to)}`),
    select: (d) => d.meals,
  });
}
export function useMedLogs(from: string, to: string) {
  return useQuery({
    queryKey: ['medlogs', from, to],
    queryFn: () => api<{ logs: MedLog[] }>(`/api/medication-logs?${q(from, to)}`),
    select: (d) => d.logs,
  });
}
export function useMemos(from: string, to: string) {
  return useQuery({
    queryKey: ['memos', from, to],
    queryFn: () => api<{ memos: Memo[] }>(`/api/memos?${q(from, to)}`),
    select: (d) => d.memos,
  });
}
export function useMedications() {
  return useQuery({
    queryKey: ['medications'],
    queryFn: () => api<{ medications: Medication[] }>('/api/medications'),
    select: (d) => d.medications,
  });
}
export function useSettings() {
  return useQuery({
    queryKey: ['settings'],
    queryFn: () => api<{ settings: Settings }>('/api/settings'),
    select: (d) => d.settings,
    staleTime: 5 * 60 * 1000,
  });
}

/** 어제·오늘 (자정 넘긴 저녁 식후 연결용) */
export function useRecentRange() {
  const { today, timeZone } = useToday();
  return { from: addDays(today, -1), to: today, today, timeZone };
}

// ---------- 단건 조회 ----------
export const fetchReading = (id: number) =>
  api<{ reading: Reading }>(`/api/glucose/${id}`).then((d) => d.reading);
export const fetchMeal = (id: number) =>
  api<{ meal: Meal }>(`/api/meals/${id}`).then((d) => d.meal);
export const fetchMemo = (id: number) =>
  api<{ memo: Memo }>(`/api/memos/${id}`).then((d) => d.memo);

// ---------- 저장 ----------
const json = (method: string, body?: unknown): RequestInit => ({
  method,
  body: body === undefined ? undefined : JSON.stringify(body),
});

export interface SaveGlucoseResult {
  reading: Reading;
  judgement: Judgement;
}
export interface SaveMealResult {
  meal: Meal;
  notifyAt: string | null;
  askPostNow: boolean;
}

export const recordApi = {
  saveGlucose: (body: GlucoseInput, id?: number) =>
    api<SaveGlucoseResult>(
      id ? `/api/glucose/${id}` : '/api/glucose',
      json(id ? 'PATCH' : 'POST', body),
    ),
  saveMeal: (body: MealInput, id?: number) =>
    api<SaveMealResult>(id ? `/api/meals/${id}` : '/api/meals', json(id ? 'PATCH' : 'POST', body)),
  saveMemo: (body: MemoInput, id?: number) =>
    api<{ memo: Memo }>(id ? `/api/memos/${id}` : '/api/memos', json(id ? 'PATCH' : 'POST', body)),
  createMedLogs: (body: MedicationLogInput) =>
    api<{ logs: MedLog[]; recordDate: string }>('/api/medication-logs', json('POST', body)),
  updateMedLogs: (date: string, slot: MedicationSlot, body: MedicationLogInput) =>
    api<{ logs: MedLog[] }>(`/api/medication-logs/group/${date}/${slot}`, json('PUT', body)),

  remove: (kind: 'glucose' | 'meals' | 'memos', id: number) =>
    api<void>(`/api/${kind}/${id}`, json('DELETE')),
  restore: (kind: 'glucose' | 'meals' | 'memos', id: number) =>
    api<unknown>(`/api/${kind}/${id}/restore`, json('POST')),
  removeMedGroup: (date: string, slot: MedicationSlot) =>
    api<{ ids: number[] }>(`/api/medication-logs/group/${date}/${slot}`, json('DELETE')),
  restoreMedLogs: (ids: number[]) =>
    api<unknown>('/api/medication-logs/restore', json('POST', { ids })),
};

export function useMedicationMutations() {
  const qc = useQueryClient();
  const done = () => qc.invalidateQueries({ queryKey: ['medications'] });
  return {
    save: useMutation({
      mutationFn: ({ id, body }: { id?: number; body: MedicationInput }) =>
        api<{ medication: Medication }>(
          id ? `/api/medications/${id}` : '/api/medications',
          json(id ? 'PATCH' : 'POST', body),
        ),
      onSuccess: done,
    }),
    remove: useMutation({
      mutationFn: (id: number) => api<void>(`/api/medications/${id}`, json('DELETE')),
      onSuccess: done,
    }),
  };
}
