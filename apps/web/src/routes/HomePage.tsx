import { formatDateKo, PLAN_LABEL, type PlanItem, type PlanKey } from '@hc/shared';
import { useEffect, useMemo, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router';
import page from '../components/layout/page.module.css';
import { RecordRow } from '../components/RecordRow';
import { useToast } from '../components/Toast';
import { AddSheet } from '../features/AddSheet';
import { InstallPopup } from '../features/pwa/InstallPopup';
import { welcomeSeen } from '../features/pwa/WelcomePage';
import { groupMedLogs, type RecordRowData, toRows } from '../features/records/rows';
import { hm } from '../lib/datetime';
import { useMe } from '../lib/auth';
import { type TodayData, useTodayData } from '../lib/records';
import styles from './HomePage.module.css';

const MORNING: PlanKey[] = ['FASTING', 'MORNING_MED', 'BREAKFAST'];

/** 아직 안 한 항목을 누르면 열 입력 화면 */
export function inputUrl(key: PlanKey, d: TodayData): string {
  const lunch = d.meals.find((m) => m.type === 'LUNCH');
  const dinner = d.meals.find((m) => m.type === 'DINNER' && !m.skipped);
  switch (key) {
    case 'FASTING':
      return '/new/glucose?slot=FASTING';
    case 'MORNING_MED':
      return '/new/meds?slot=MORNING';
    case 'BREAKFAST':
      return '/new/meal?type=BREAKFAST';
    case 'LUNCH':
      return '/new/meal?type=LUNCH';
    case 'LUNCH_POST':
      return `/new/glucose?slot=LUNCH_POST${lunch ? `&meal=${lunch.id}` : ''}`;
    case 'EVENING_MED':
      return '/new/meds?slot=EVENING';
    case 'DINNER':
      return '/new/meal?type=DINNER';
    case 'DINNER_POST':
      return `/new/glucose?slot=DINNER_POST${dinner ? `&meal=${dinner.id}` : ''}`;
  }
}

/** 기본 항목을 채운 기록의 행 key (toRows의 key와 같은 규칙) */
function recordKeyFor(key: PlanKey, d: TodayData): string | null {
  const readingSlot: Partial<Record<PlanKey, string>> = {
    FASTING: 'FASTING',
    LUNCH_POST: 'LUNCH_POST',
    DINNER_POST: 'DINNER_POST',
  };
  const mealType: Partial<Record<PlanKey, string>> = {
    BREAKFAST: 'BREAKFAST',
    LUNCH: 'LUNCH',
    DINNER: 'DINNER',
  };
  const medSlot: Partial<Record<PlanKey, string>> = {
    MORNING_MED: 'MORNING',
    EVENING_MED: 'EVENING',
  };
  const r = readingSlot[key] && d.readings.find((x) => x.slot === readingSlot[key]);
  if (r) return `g${r.id}`;
  const m = mealType[key] && d.meals.find((x) => x.type === mealType[key]);
  if (m) return `m${m.id}`;
  const g = medSlot[key] && groupMedLogs(d.medLogs).find((x) => x.slot === medSlot[key]);
  if (g) return `d${g.date}${g.slot}`;
  return null;
}

/** 새벽(04시 전)은 전날 밤 뒤로 보낸다 */
const sortKey = (time: string) => {
  const [h, m] = time.split(':').map(Number);
  const min = (h ?? 0) * 60 + (m ?? 0);
  return min < 240 ? min + 1440 : min;
};

interface TimelineRow {
  key: string;
  time: string;
  row?: RecordRowData;
  plan?: PlanItem;
}

function planSub(p: PlanItem): string | undefined {
  if (p.key !== 'DINNER_POST' || p.status === 'NA') return undefined;
  if (!p.due) return '저녁 식사 2시간 뒤';
  return p.status === 'UPCOMING' ? `${p.due} 알림 예정` : undefined;
}

/** SCR-01 홈: 다음 할 일, 오늘 기록 N / 8, 타임라인 */
export function HomePage() {
  const today = useTodayData();
  const isDemo = useMe().data?.isDemo === true;
  const [adding, setAdding] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const toast = useToast();

  useEffect(() => {
    if ((location.state as { morningDone?: boolean } | null)?.morningDone) {
      toast('아침 기록을 모두 마쳤어요');
      navigate('.', { replace: true, state: null });
    }
  }, [location.state, navigate, toast]);

  const timeline = useMemo<TimelineRow[]>(() => {
    const d = today.data;
    if (!d) return [];
    const rows = toRows(d, d.targets);
    const byKey = new Map(rows.map((r) => [r.key, r]));
    const used = new Set<string>();
    const list: TimelineRow[] = [];
    for (const item of d.plan.items) {
      const k = item.status === 'DONE' ? recordKeyFor(item.key, d) : null;
      const row = k ? byKey.get(k) : undefined;
      if (row && k) {
        used.add(k);
        list.push({
          key: item.key,
          time: hm(row.at),
          row: { ...row, title: PLAN_LABEL[item.key] },
        });
      } else {
        list.push({ key: item.key, time: item.due ?? '', plan: item });
      }
    }
    for (const r of rows) {
      if (!used.has(r.key)) list.push({ key: r.key, time: hm(r.at), row: r });
    }
    // 시각이 없는 항목(저녁 먹기 전의 저녁 식후)은 21:40 자리에
    return list
      .map((x, i) => ({ x, i, k: x.time ? sortKey(x.time) : 1300 }))
      .sort((a, b) => a.k - b.k || a.i - b.i)
      .map(({ x }) => x);
  }, [today.data]);

  const d = today.data;
  const next = d?.plan.next;

  // 처음 로그인한 뒤 한 번: 설치·알림 안내 (SCR-09)
  if (!isDemo && !welcomeSeen()) return <Navigate to="/welcome" replace />;

  return (
    <main className={page.page}>
      <header className={page.head}>
        <p className={page.eyebrow}>{d ? formatDateKo(d.date) : ' '}</p>
        <h1 className={page.title}>
          오늘 기록
          {d && (
            <span className={styles.count}>
              {d.plan.done} / {d.plan.total}
            </span>
          )}
        </h1>
      </header>

      {d &&
        (next ? (
          <section className={styles.next}>
            <div>
              <p className={styles.nextLabel}>
                다음 할 일{next.status === 'MISSED' && <span className={styles.missed}>놓침</span>}
              </p>
              <p className={styles.nextTitle}>{PLAN_LABEL[next.key]}</p>
              {next.due && <p className={styles.nextDue}>{next.due} 예정</p>}
            </div>
            <Link
              className={styles.nextButton}
              to={MORNING.includes(next.key) ? '/flow/morning' : inputUrl(next.key, d)}
            >
              기록하기
            </Link>
          </section>
        ) : (
          <section className={`${styles.next} ${styles.complete}`}>
            <p className={styles.nextTitle}>오늘 기록 완료</p>
            <p className={styles.nextDue}>기본 항목 {d.plan.total}개를 모두 기록했어요</p>
          </section>
        ))}

      <section className={page.card}>
        {today.isPending ? (
          <p className={page.empty}>불러오는 중…</p>
        ) : !d ? (
          <p className={page.empty}>기록을 불러오지 못했어요.</p>
        ) : (
          <ul className={page.list}>
            {timeline.map((t) => (
              <li key={t.key}>
                {t.row ? (
                  <RecordRow
                    to={t.row.to}
                    time={t.time}
                    dot={
                      t.row.kind === 'glucose' && t.row.value?.tone === 'HIGH' ? 'high' : t.row.kind
                    }
                    title={t.row.title}
                    sub={t.row.sub}
                    value={t.row.value}
                  />
                ) : (
                  <RecordRow
                    to={inputUrl(t.plan!.key, d)}
                    time={t.time || '—'}
                    dot="empty"
                    muted
                    title={PLAN_LABEL[t.plan!.key]}
                    sub={planSub(t.plan!)}
                    status={
                      t.plan!.status === 'MISSED'
                        ? { text: '놓침', tone: 'missed' }
                        : t.plan!.status === 'NA'
                          ? { text: '해당 없음', tone: 'na' }
                          : { text: '예정', tone: 'upcoming' }
                    }
                  />
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <button type="button" className={page.fab} onClick={() => setAdding(true)}>
        + 기록
      </button>
      {adding && <AddSheet onClose={() => setAdding(false)} />}
      {!isDemo && <InstallPopup />}
    </main>
  );
}
