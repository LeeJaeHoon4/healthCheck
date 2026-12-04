import { describe, expect, it } from 'vitest';
import { buildReport, type ReportInput } from './report';

const TZ = 'Asia/Seoul';
const kst = (s: string) => new Date(`${s}+09:00`);
const targets = { fasting: 80, post: 120, tolerance: 20, hypo: 70 };
const times = { fasting: 570, lunchPost: 810, dinnerMed: 1260 };

const r = (
  date: string,
  slot: 'FASTING' | 'LUNCH_POST' | 'DINNER_POST' | 'OTHER',
  value: number,
  hm = '09:00',
) => ({
  slot,
  value,
  recordDate: date,
  measuredAt: kst(`${date}T${hm}:00`),
});

const base = (over: Partial<ReportInput> = {}): ReportInput => ({
  from: '2026-12-01',
  to: '2026-12-03',
  now: kst('2026-12-04T08:00:00'),
  timeZone: TZ,
  targets,
  times,
  readings: [],
  meals: [],
  medLogs: [],
  medications: [],
  ...over,
});

describe('buildReport', () => {
  it('시점별 평균(정수 반올림), 최저·최고, 기타 제외', () => {
    const rep = buildReport(
      base({
        readings: [
          r('2026-12-01', 'FASTING', 90),
          r('2026-12-02', 'FASTING', 95),
          r('2026-12-03', 'FASTING', 100),
          r('2026-12-01', 'OTHER', 300),
        ],
      }),
    );
    expect(rep.slots.FASTING).toEqual({ avg: 95, min: 90, max: 100, n: 3 });
    expect(rep.slots.LUNCH_POST.avg).toBeNull();
    expect(rep.high).toBe(0);
  });

  it('목표 달성 비율: 공복 60~100, 식후 70~140', () => {
    const rep = buildReport(
      base({
        readings: [
          r('2026-12-01', 'FASTING', 100), // 안
          r('2026-12-02', 'FASTING', 101), // 밖 (고혈당)
          r('2026-12-01', 'LUNCH_POST', 140, '14:00'), // 안
          r('2026-12-02', 'LUNCH_POST', 65, '14:00'), // 밖 (저혈당)
        ],
      }),
    );
    expect(rep.inTargetRate).toBe(0.5);
    expect(rep.high).toBe(1);
    expect(rep.low).toBe(1);
  });

  it('측정 횟수: 예정 = 일수 × 3 − 저녁 안 먹은 날', () => {
    const rep = buildReport(
      base({
        readings: [r('2026-12-01', 'FASTING', 90), r('2026-12-01', 'FASTING', 92, '09:30')],
        meals: [
          {
            type: 'DINNER',
            recordDate: '2026-12-02',
            skipped: true,
            menu: '',
            eatenAt: kst('2026-12-02T19:00:00'),
          },
        ],
      }),
    );
    expect(rep.expected).toBe(8);
    expect(rep.measured).toBe(1); // 같은 날 같은 시점은 한 번
  });

  it('오늘은 아직 시각이 안 된 측정을 빼고, 미래 날짜는 오늘로 줄인다', () => {
    const rep = buildReport(
      base({ from: '2026-12-04', to: '2026-12-10', now: kst('2026-12-04T10:00:00') }),
    );
    expect(rep.to).toBe('2026-12-04');
    expect(rep.days).toBe(1);
    expect(rep.expected).toBe(1); // 09:30 공복만 지남
  });

  it('그래프·일지는 먼저 잰 값, 일지는 최신순, 안 먹은 저녁 표시', () => {
    const rep = buildReport(
      base({
        readings: [
          r('2026-12-01', 'FASTING', 110, '09:10'),
          r('2026-12-01', 'FASTING', 90, '08:50'),
        ],
        meals: [
          {
            type: 'DINNER',
            recordDate: '2026-12-03',
            skipped: true,
            menu: '',
            eatenAt: kst('2026-12-03T19:00:00'),
          },
          {
            type: 'LUNCH',
            recordDate: '2026-12-01',
            skipped: false,
            menu: '국수',
            eatenAt: kst('2026-12-01T12:00:00'),
          },
        ],
      }),
    );
    expect(rep.series[0]).toMatchObject({ date: '2026-12-01', FASTING: 90, lunchMenu: '국수' });
    expect(rep.journal[0]).toMatchObject({ date: '2026-12-03', dinnerSkipped: true });
    expect(rep.slots.FASTING.avg).toBe(100); // 평균에는 둘 다
  });

  it('복용률: 약별로, 일부만 체크하면 빠진 약은 안 먹은 것', () => {
    const rep = buildReport(
      base({
        medications: [
          { id: 1, morning: true, evening: true },
          { id: 2, morning: true, evening: false },
        ],
        medLogs: [
          { medicationId: 1, slot: 'MORNING', recordDate: '2026-12-01' },
          { medicationId: 2, slot: 'MORNING', recordDate: '2026-12-01' },
          { medicationId: 1, slot: 'EVENING', recordDate: '2026-12-01' },
          { medicationId: 1, slot: 'MORNING', recordDate: '2026-12-02' },
        ],
      }),
    );
    // 하루 3번(약1 아침·저녁, 약2 아침) × 3일 = 9
    expect(rep.adherence).toEqual({ taken: 4, expected: 9, rate: 4 / 9 });
  });

  it('기록이 없으면 hasData false', () => {
    expect(buildReport(base()).hasData).toBe(false);
  });
});
