import type { JournalRow, ReportSlot, SlotStat, Targets } from '@hc/shared';
import { GLUCOSE_SLOT_LABEL } from '@hc/shared';
import { useState } from 'react';
import styles from './Report.module.css';

/** 시점별 색 (tokens.css와 같음). 검증: 밝은 배경에서 색약 구분 통과, 주황은 대비가 낮아 범례·표로 보완 */
export const SLOT_COLOR: Record<ReportSlot, string> = {
  FASTING: '#2F6BFF',
  LUNCH_POST: '#E8853A',
  DINNER_POST: '#8B5CF6',
};
const SLOTS: ReportSlot[] = ['FASTING', 'LUNCH_POST', 'DINNER_POST'];

export function Legend() {
  return (
    <ul className={styles.legend}>
      {SLOTS.map((s) => (
        <li key={s}>
          <span style={{ background: SLOT_COLOR[s] }} />
          {GLUCOSE_SLOT_LABEL[s]}
        </li>
      ))}
    </ul>
  );
}

const W = 340;
const H = 200;
const PAD = { l: 34, r: 12, t: 10, b: 24 };

const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;

/** 기간 추이: 날짜별 세 시점 선 3개, 빠진 날은 선을 끊고, 목표는 점선 */
export function TrendChart({ series, targets }: { series: JournalRow[]; targets: Targets }) {
  const [hover, setHover] = useState<number | null>(null);
  const values = series.flatMap((r) =>
    SLOTS.map((s) => r[s]).filter((v): v is number => v != null),
  );
  const yMin = Math.min(targets.hypo - 10, ...values);
  const yMax = Math.max(targets.post + targets.tolerance + 20, ...values);
  const lo = Math.floor(yMin / 20) * 20;
  const hi = Math.ceil(yMax / 20) * 20;
  const n = series.length;
  const x = (i: number) =>
    PAD.l + (n <= 1 ? (W - PAD.l - PAD.r) / 2 : (i * (W - PAD.l - PAD.r)) / (n - 1));
  const y = (v: number) => PAD.t + ((hi - v) * (H - PAD.t - PAD.b)) / (hi - lo);
  const ticks = Array.from({ length: Math.floor((hi - lo) / 40) + 1 }, (_, i) => lo + i * 40);
  const showDots = n <= 31;

  /** 값이 있는 구간마다 선을 나눈다 */
  const paths = (slot: ReportSlot) => {
    const segs: string[] = [];
    let cur = '';
    series.forEach((r, i) => {
      const v = r[slot];
      if (v == null) {
        if (cur) segs.push(cur);
        cur = '';
        return;
      }
      cur += `${cur ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`;
    });
    if (cur) segs.push(cur);
    return segs;
  };

  const labelEvery = Math.max(1, Math.ceil(n / 6));
  const onMove = (e: React.PointerEvent<SVGRectElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * (W - PAD.l - PAD.r);
    const i = n <= 1 ? 0 : Math.round((px / (W - PAD.l - PAD.r)) * (n - 1));
    setHover(Math.min(n - 1, Math.max(0, i)));
  };
  const hv = hover != null ? series[hover] : null;

  return (
    <div className={styles.chartWrap}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className={styles.chart}
        role="img"
        aria-label="기간 추이 그래프"
      >
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} className={styles.grid} />
            <text x={PAD.l - 6} y={y(t) + 4} className={styles.axis} textAnchor="end">
              {t}
            </text>
          </g>
        ))}
        {/* 목표값 점선 */}
        <line
          x1={PAD.l}
          x2={W - PAD.r}
          y1={y(targets.fasting)}
          y2={y(targets.fasting)}
          className={styles.target}
        />
        <line
          x1={PAD.l}
          x2={W - PAD.r}
          y1={y(targets.post)}
          y2={y(targets.post)}
          className={styles.target}
        />
        <text x={W - PAD.r} y={y(targets.post) - 4} className={styles.axis} textAnchor="end">
          식후 목표 {targets.post}
        </text>
        <text x={W - PAD.r} y={y(targets.fasting) - 4} className={styles.axis} textAnchor="end">
          공복 목표 {targets.fasting}
        </text>
        {series.map((r, i) =>
          i % labelEvery === 0 || i === n - 1 ? (
            <text key={r.date} x={x(i)} y={H - 6} className={styles.axis} textAnchor="middle">
              {md(r.date)}
            </text>
          ) : null,
        )}
        {hover != null && (
          <line x1={x(hover)} x2={x(hover)} y1={PAD.t} y2={H - PAD.b} className={styles.cross} />
        )}
        {SLOTS.map((s) => (
          <g key={s}>
            {paths(s).map((d, k) => (
              <path
                key={k}
                d={d}
                fill="none"
                stroke={SLOT_COLOR[s]}
                strokeWidth={2}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            ))}
            {series.map((r, i) =>
              r[s] != null && (showDots || hover === i) ? (
                <circle
                  key={r.date}
                  cx={x(i)}
                  cy={y(r[s]!)}
                  r={hover === i ? 4.5 : 3}
                  fill={SLOT_COLOR[s]}
                  stroke="var(--color-card)"
                  strokeWidth={1.5}
                />
              ) : null,
            )}
          </g>
        ))}
        <rect
          x={PAD.l}
          y={PAD.t}
          width={W - PAD.l - PAD.r}
          height={H - PAD.t - PAD.b}
          fill="transparent"
          onPointerMove={onMove}
          onPointerDown={onMove}
          onPointerLeave={() => setHover(null)}
        />
      </svg>
      {hv && (
        <div className={styles.tooltip}>
          <strong>{md(hv.date)}</strong>
          {SLOTS.map((s) => (
            <span key={s}>
              <i style={{ background: SLOT_COLOR[s] }} />
              {GLUCOSE_SLOT_LABEL[s]} {hv[s] ?? '–'}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

/** 시점별 분포: 최저~최고 세로선과 평균 점 */
export function DistChart({
  slots,
  targets,
}: {
  slots: Record<ReportSlot, SlotStat>;
  targets: Targets;
}) {
  const vals = SLOTS.flatMap((s) => [slots[s].min, slots[s].max]).filter(
    (v): v is number => v != null,
  );
  const lo = Math.floor(Math.min(targets.hypo - 10, ...vals) / 20) * 20;
  const hi = Math.ceil(Math.max(targets.post + targets.tolerance + 20, ...vals) / 20) * 20;
  const h = 170;
  const top = 10;
  const bottom = 30;
  const y = (v: number) => top + ((hi - v) * (h - top - bottom)) / (hi - lo);
  const col = (i: number) => 70 + i * 100;
  const ticks = Array.from({ length: Math.floor((hi - lo) / 40) + 1 }, (_, i) => lo + i * 40);
  return (
    <svg
      viewBox={`0 0 ${W} ${h}`}
      className={styles.chart}
      role="img"
      aria-label="시점별 분포 그래프"
    >
      {ticks.map((t) => (
        <g key={t}>
          <line x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} className={styles.grid} />
          <text x={PAD.l - 6} y={y(t) + 4} className={styles.axis} textAnchor="end">
            {t}
          </text>
        </g>
      ))}
      {SLOTS.map((s, i) => {
        const st = slots[s];
        return (
          <g key={s}>
            {st.min != null && st.max != null && (
              <line
                x1={col(i)}
                x2={col(i)}
                y1={y(st.max)}
                y2={y(st.min)}
                stroke={SLOT_COLOR[s]}
                strokeWidth={6}
                strokeLinecap="round"
                opacity={0.35}
              />
            )}
            {st.avg != null && (
              <>
                <circle
                  cx={col(i)}
                  cy={y(st.avg)}
                  r={6}
                  fill={SLOT_COLOR[s]}
                  stroke="var(--color-card)"
                  strokeWidth={2}
                />
                <text x={col(i) + 12} y={y(st.avg) + 4} className={styles.value}>
                  {st.avg}
                </text>
              </>
            )}
            <text x={col(i)} y={h - 10} className={styles.axis} textAnchor="middle">
              {GLUCOSE_SLOT_LABEL[s]}
              {st.n ? ` (${st.min}~${st.max})` : ' (없음)'}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
