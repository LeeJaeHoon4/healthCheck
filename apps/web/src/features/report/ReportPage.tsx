import {
  addDays,
  formatDateKo,
  judge,
  type Report,
  type ReportSlot,
  type Targets,
} from '@hc/shared';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from '../../components/Button';
import { Chips } from '../../components/Chips';
import { formStyles as f } from '../../components/FormPage';
import page from '../../components/layout/page.module.css';
import { Sheet } from '../../components/Sheet';
import { api } from '../../lib/api';
import { useToday } from '../../lib/records';
import { DistChart, Legend, SLOT_COLOR, TrendChart, useVisibleSlots } from './charts';
import styles from './Report.module.css';

type Preset = 'sinceVisit' | '14' | '30' | '90' | 'custom';
interface RangeChoice {
  preset: Preset;
  from?: string;
  to?: string;
}

const KEY = 'hc_report_range';
const PRESETS = [
  { value: 'sinceVisit', label: '지난 진료 이후' },
  { value: '14', label: '최근 14일' },
  { value: '30', label: '30일' },
  { value: '90', label: '90일' },
  { value: 'custom', label: '직접 지정' },
] as const;

function loadChoice(): RangeChoice {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '') as RangeChoice;
    if (v && PRESETS.some((p) => p.value === v.preset)) return v;
  } catch {
    /* 기본값 */
  }
  return { preset: 'sinceVisit' };
}

function resolve(c: RangeChoice, today: string, lastVisit: string | null) {
  switch (c.preset) {
    case 'sinceVisit':
      return lastVisit
        ? { from: lastVisit, to: today, label: '지난 진료 이후' }
        : { from: addDays(today, -13), to: today, label: '최근 14일 (진료일 없음)' };
    case 'custom':
      if (c.from && c.to) return { from: c.from, to: c.to, label: '직접 지정' };
      return { from: addDays(today, -13), to: today, label: '최근 14일' };
    default: {
      const n = Number(c.preset);
      return { from: addDays(today, -(n - 1)), to: today, label: `최근 ${n}일` };
    }
  }
}

const SLOT_NAMES: Record<ReportSlot, string> = {
  FASTING: '공복',
  LUNCH_POST: '점심 식후',
  DINNER_POST: '저녁 식후',
};

/** SCR-06 진료용 리포트 (+ SCR-13 기간 선택) */
export function ReportPage() {
  const { today } = useToday();
  const [choice, setChoice] = useState<RangeChoice>(loadChoice);
  const [picking, setPicking] = useState(false);
  const trend = useVisibleSlots();
  const last = useQuery({
    queryKey: ['report', 'last-visit'],
    queryFn: () => api<{ lastVisit: string | null }>('/api/report/last-visit'),
  });
  const range = last.data ? resolve(choice, today, last.data.lastVisit) : null;
  const report = useQuery({
    queryKey: ['report', range?.from, range?.to],
    queryFn: () =>
      api<{ report: Report; targets: Targets }>(`/api/report?from=${range!.from}&to=${range!.to}`),
    enabled: range != null,
  });

  const choose = (c: RangeChoice) => {
    setChoice(c);
    try {
      localStorage.setItem(KEY, JSON.stringify(c));
    } catch {
      /* 기억하지 못해도 이번에는 적용 */
    }
    setPicking(false);
  };

  const r = report.data?.report;
  const t = report.data?.targets;

  return (
    <main className={`${page.page} ${styles.page}`}>
      <header className={styles.header}>
        <div>
          <h1 className={page.title}>진료용 리포트</h1>
          {range && (
            <p className={styles.period}>
              {range.label}
              <br />
              {formatDateKo(range.from)} ~ {formatDateKo(r?.to ?? range.to)}
              {r && ` · ${r.days}일`}
            </p>
          )}
        </div>
        <div className={styles.actions}>
          <button type="button" onClick={() => setPicking(true)}>
            기간 변경
          </button>
          <button type="button" onClick={() => window.print()}>
            인쇄
          </button>
        </div>
      </header>

      {report.isPending && <p className={page.empty}>계산하는 중…</p>}
      {r && t && !r.hasData && <p className={page.empty}>이 기간에는 기록이 없어요</p>}

      {r && t && r.hasData && (
        <>
          <section className={styles.stats}>
            {(['FASTING', 'LUNCH_POST', 'DINNER_POST'] as const).map((s) => {
              const avg = r.slots[s].avg;
              const high = avg != null && judge(avg, s, t) === 'HIGH';
              return (
                <div key={s} className={styles.stat}>
                  <span className={styles.statLabel}>
                    <i style={{ background: SLOT_COLOR[s] }} />
                    {SLOT_NAMES[s]} 평균
                  </span>
                  <strong className={high ? styles.high : undefined}>{avg ?? '–'}</strong>
                  <small>
                    목표 {s === 'FASTING' ? t.fasting : t.post}±{t.tolerance} · {r.slots[s].n}회
                  </small>
                </div>
              );
            })}
            <div className={styles.stat}>
              <span className={styles.statLabel}>목표 달성</span>
              <strong>
                {r.inTargetRate == null ? '–' : `${Math.round(r.inTargetRate * 100)}%`}
              </strong>
              <small>목표 범위 안 측정 비율</small>
            </div>
            <div className={styles.stat}>
              <span className={styles.statLabel}>측정 횟수</span>
              <strong>
                {r.measured}
                <small> / {r.expected}</small>
              </strong>
              <small>하루 3번 기준</small>
            </div>
            <div className={styles.stat}>
              <span className={styles.statLabel}>고혈당 · 저혈당</span>
              <strong>
                <span className={r.high ? styles.high : undefined}>{r.high}</span>
                <small> · </small>
                <span className={r.low ? styles.low : undefined}>{r.low}</span>
              </strong>
              <small>회 (기타 측정 제외)</small>
            </div>
          </section>

          <section className={styles.section}>
            <h2>기간 추이</h2>
            <Legend visible={trend.visible} onToggle={trend.toggle} />
            <TrendChart series={r.series} targets={t} visible={trend.visible} />
          </section>

          <section className={styles.section}>
            <h2>시점별 분포</h2>
            <p className={styles.caption}>세로선은 최저~최고, 점은 평균</p>
            <DistChart slots={r.slots} targets={t} />
          </section>

          <section className={styles.section}>
            <h2>혈당 일지</h2>
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>날짜</th>
                    <th>공복</th>
                    <th>점심 식후</th>
                    <th>저녁 식후</th>
                  </tr>
                </thead>
                <tbody>
                  {r.journal.map((row) => (
                    <tr key={row.date}>
                      <th scope="row">{formatDateKo(row.date).replace(/ \(/, '\n(')}</th>
                      <Cell v={row.FASTING} slot="FASTING" t={t} />
                      <Cell v={row.LUNCH_POST} slot="LUNCH_POST" t={t} menu={row.lunchMenu} />
                      <Cell
                        v={row.DINNER_POST}
                        slot="DINNER_POST"
                        t={t}
                        menu={row.dinnerSkipped ? '안 먹음' : row.dinnerMenu}
                        skipped={row.dinnerSkipped}
                      />
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {r.adherence && (
            <section className={styles.section}>
              <h2>약·인슐린 복용률</h2>
              <p className={styles.adherence}>
                <strong>
                  {r.adherence.rate == null ? '–' : `${Math.round(r.adherence.rate * 100)}%`}
                </strong>
                <span>
                  기록한 투여 {r.adherence.taken}회 / 예정 {r.adherence.expected}회
                </span>
              </p>
              <div className={styles.bar}>
                <span style={{ width: `${Math.round((r.adherence.rate ?? 0) * 100)}%` }} />
              </div>
            </section>
          )}
        </>
      )}

      {picking && (
        <RangeSheet
          choice={choice}
          today={today}
          hasVisit={!!last.data?.lastVisit}
          onClose={() => setPicking(false)}
          onChoose={choose}
        />
      )}
    </main>
  );
}

function Cell({
  v,
  slot,
  t,
  menu,
  skipped,
}: {
  v: number | null;
  slot: ReportSlot;
  t: Targets;
  menu?: string | null;
  skipped?: boolean;
}) {
  const tone = v == null ? null : judge(v, slot, t);
  return (
    <td>
      {skipped ? (
        <span className={styles.na}>안 먹음</span>
      ) : (
        <span className={tone === 'HIGH' ? styles.high : tone === 'LOW' ? styles.low : undefined}>
          {v ?? '–'}
        </span>
      )}
      {menu && !skipped && <small className={styles.menu}>{menu}</small>}
    </td>
  );
}

/** SCR-13 리포트 기간 선택 */
function RangeSheet({
  choice,
  today,
  hasVisit,
  onClose,
  onChoose,
}: {
  choice: RangeChoice;
  today: string;
  hasVisit: boolean;
  onClose: () => void;
  onChoose: (c: RangeChoice) => void;
}) {
  const [preset, setPreset] = useState<Preset>(choice.preset);
  const [from, setFrom] = useState(choice.from ?? addDays(today, -13));
  const [to, setTo] = useState(choice.to ?? today);
  const tooLong = (Date.parse(to) - Date.parse(from)) / 86400000 > 365;
  const invalid = preset === 'custom' && (!from || !to || from > to || tooLong);

  return (
    <Sheet title="리포트 기간" onClose={onClose}>
      <div className={styles.sheet}>
        <Chips label="기간" options={PRESETS} value={preset} onChange={setPreset} />
        {preset === 'sinceVisit' && !hasVisit && (
          <p className={styles.caption}>
            등록한 진료일이 없어서 최근 14일을 보여 줘요. 설정 → 진료일에서 추가할 수 있어요.
          </p>
        )}
        {preset === 'custom' && (
          <div className={styles.dates}>
            <input
              type="date"
              className={f.input}
              value={from}
              max={to}
              onChange={(e) => setFrom(e.target.value)}
            />
            <span>~</span>
            <input
              type="date"
              className={f.input}
              value={to}
              max={today}
              onChange={(e) => setTo(e.target.value)}
            />
          </div>
        )}
        {preset === 'custom' && tooLong && <p className={f.error}>기간은 1년까지 고를 수 있어요</p>}
        <Button
          disabled={invalid}
          onClick={() => onChoose(preset === 'custom' ? { preset, from, to } : { preset })}
        >
          적용
        </Button>
      </div>
    </Sheet>
  );
}
