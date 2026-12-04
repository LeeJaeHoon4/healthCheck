import {
  formatDateKo,
  GLUCOSE_SLOT_LABEL,
  judge,
  MEAL_TYPE_LABEL,
  MEDICATION_SLOT_LABEL,
  type Targets,
} from '@hc/shared';
import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { Button } from '../components/Button';
import { useToast } from '../components/Toast';
import { AddSheet } from '../features/AddSheet';
import { useLogout, useMe } from '../lib/auth';
import { hm } from '../lib/datetime';
import {
  type MedLog,
  useMeals,
  useMedLogs,
  useMemos,
  useReadings,
  useSettings,
  useToday,
} from '../lib/records';
import styles from './HomePage.module.css';

interface Item {
  key: string;
  at: string;
  kind: 'glucose' | 'meal' | 'med' | 'memo';
  title: string;
  sub?: string;
  value?: { text: string; tone: 'HIGH' | 'LOW' | 'OK' };
  to: string;
}

/**
 * SCR-01 홈 — M2 임시 버전: 오늘 기록 목록과 기록 버튼.
 * M3에서 '다음 할 일'·타임라인(N / 8)으로 바뀐다.
 */
export function HomePage() {
  const me = useMe();
  const logout = useLogout();
  const navigate = useNavigate();
  const location = useLocation();
  const toast = useToast();
  const { today } = useToday();
  const [adding, setAdding] = useState(false);

  const readings = useReadings(today, today);
  const meals = useMeals(today, today);
  const logs = useMedLogs(today, today);
  const memos = useMemos(today, today);
  const settings = useSettings();

  useEffect(() => {
    if ((location.state as { morningDone?: boolean } | null)?.morningDone) {
      toast('아침 기록을 모두 마쳤어요');
      navigate('.', { replace: true, state: null });
    }
  }, [location.state, navigate, toast]);

  const items = useMemo(() => {
    const t: Targets | null = settings.data
      ? {
          fasting: settings.data.targetFasting,
          post: settings.data.targetPost,
          tolerance: settings.data.tolerance,
          hypo: settings.data.hypoThreshold,
        }
      : null;
    const list: Item[] = [];
    for (const r of readings.data ?? []) {
      list.push({
        key: `g${r.id}`,
        at: r.measuredAt,
        kind: 'glucose',
        title: `${GLUCOSE_SLOT_LABEL[r.slot]} 혈당`,
        sub: r.memo ?? undefined,
        value: { text: String(r.value), tone: t ? judge(r.value, r.slot, t) : 'OK' },
        to: `/edit/glucose/${r.id}`,
      });
    }
    for (const m of meals.data ?? []) {
      list.push({
        key: `m${m.id}`,
        at: m.eatenAt,
        kind: 'meal',
        title: `${MEAL_TYPE_LABEL[m.type]} 메뉴`,
        sub: m.skipped ? '안 먹음' : m.menu,
        to: `/edit/meal/${m.id}`,
      });
    }
    const groups = new Map<string, MedLog[]>();
    for (const l of logs.data ?? []) {
      groups.set(l.slot, [...(groups.get(l.slot) ?? []), l]);
    }
    for (const [slot, g] of groups) {
      list.push({
        key: `d${slot}`,
        at: g[0]!.takenAt,
        kind: 'med',
        title: `${MEDICATION_SLOT_LABEL[slot as 'MORNING']} 약·인슐린`,
        sub: g.map((l) => (l.dose ? `${l.name} ${l.dose}단위` : l.name)).join(', '),
        to: `/edit/meds/${today}/${slot}`,
      });
    }
    for (const n of memos.data ?? []) {
      list.push({
        key: `n${n.id}`,
        at: n.writtenAt,
        kind: 'memo',
        title: '메모',
        sub: n.content,
        to: `/edit/memo/${n.id}`,
      });
    }
    return list.sort((a, b) => a.at.localeCompare(b.at));
  }, [readings.data, meals.data, logs.data, memos.data, settings.data, today]);

  const loading = readings.isPending || meals.isPending || logs.isPending || memos.isPending;

  return (
    <main className={styles.page}>
      <header className={styles.head}>
        <p className={styles.date}>{formatDateKo(today)}</p>
        <h1 className={styles.title}>오늘 기록</h1>
      </header>

      <Link to="/flow/morning" className={styles.flow}>
        <strong>아침 기록하기</strong>
        <span>공복 혈당 → 아침 약 → 아침 메뉴</span>
      </Link>

      <section className={styles.card}>
        {loading ? (
          <p className={styles.empty}>불러오는 중…</p>
        ) : items.length === 0 ? (
          <p className={styles.empty}>아직 오늘 기록이 없어요.</p>
        ) : (
          <ul className={styles.list}>
            {items.map((i) => (
              <li key={i.key}>
                <Link to={i.to} className={styles.row}>
                  <span className={styles.time}>{hm(i.at)}</span>
                  <span className={`${styles.dot} ${styles[i.kind]}`} />
                  <span className={styles.text}>
                    <strong>{i.title}</strong>
                    {i.sub && <span>{i.sub}</span>}
                  </span>
                  {i.value && (
                    <span className={`${styles.value} ${styles[i.value.tone]}`}>
                      {i.value.text}
                    </span>
                  )}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className={styles.links}>
        <Link to="/settings/meds">약 목록 관리</Link>
        <span aria-hidden="true">·</span>
        <button type="button" onClick={() => logout.mutate()} disabled={logout.isPending}>
          로그아웃 ({me.data?.loginId})
        </button>
      </div>

      <div className={styles.fab}>
        <Button onClick={() => setAdding(true)}>+ 기록</Button>
      </div>

      {adding && <AddSheet onClose={() => setAdding(false)} />}
    </main>
  );
}
