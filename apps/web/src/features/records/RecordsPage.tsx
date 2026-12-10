import { addDays, formatDateKo } from '@hc/shared';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Chips } from '../../components/Chips';
import page from '../../components/layout/page.module.css';
import { RecordRow } from '../../components/RecordRow';
import { api } from '../../lib/api';
import { hm } from '../../lib/datetime';
import { type RecordSet, useSettings, useToday } from '../../lib/records';
import { AddSheet } from '../AddSheet';
import styles from './RecordsPage.module.css';
import { toRows } from './rows';

const FILTERS = [
  { value: 'all', label: '전체' },
  { value: 'glucose', label: '혈당' },
  { value: 'meal', label: '식사' },
  { value: 'med', label: '약·인슐린' },
  { value: 'memo', label: '메모' },
] as const;
type Filter = (typeof FILTERS)[number]['value'];

const PAGE_DAYS = 7;

/** SCR-05 기록 목록 (+ SCR-05b 빈 상태) */
export function RecordsPage() {
  const { today } = useToday();
  const [filter, setFilter] = useState<Filter>('all');
  const [adding, setAdding] = useState(false);
  const settings = useSettings();

  const query = useInfiniteQuery({
    queryKey: ['records', filter, today],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => {
      const to = addDays(today, -PAGE_DAYS * pageParam);
      const from = addDays(to, -(PAGE_DAYS - 1));
      return api<RecordSet & { hasMore: boolean }>(
        `/api/records?from=${from}&to=${to}&type=${filter}`,
      );
    },
    getNextPageParam: (last, _all, param) => (last.hasMore ? param + 1 : undefined),
  });

  const sd = settings.data;
  const targets = useMemo(
    () =>
      sd
        ? {
            fasting: sd.targetFasting,
            post: sd.targetPost,
            tolerance: sd.tolerance,
            hypo: sd.hypoThreshold,
          }
        : null,
    [sd],
  );

  /** 날짜는 최신 날부터, 하루 안에서는 시간 순(아침 → 저녁, 홈과 같은 순서) */
  const days = useMemo(() => {
    const rows = (query.data?.pages ?? []).flatMap((p) => toRows(p, targets));
    const byDate = new Map<string, typeof rows>();
    for (const r of rows) byDate.set(r.date, [...(byDate.get(r.date) ?? []), r]);
    return [...byDate.entries()]
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([date, list]) => ({
        date,
        // 자정 넘긴 저녁 식후(전날 기록)도 실제 시각 순이라 그날 맨 뒤에 온다
        list: list.sort((a, b) => Date.parse(a.at) - Date.parse(b.at)),
      }));
  }, [query.data, targets]);

  // 목록 끝이 보이면 7일씩 더 불러온다
  const sentinel = useRef<HTMLDivElement>(null);
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = query;
  useEffect(() => {
    const el = sentinel.current;
    if (!el || !hasNextPage) return;
    const io = new IntersectionObserver((entries) => {
      if (entries[0]?.isIntersecting && !isFetchingNextPage) void fetchNextPage();
    });
    io.observe(el);
    return () => io.disconnect();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

  const empty = query.isSuccess && days.length === 0 && !hasNextPage;

  return (
    <main className={page.page}>
      <header className={page.head}>
        <h1 className={page.title}>기록</h1>
      </header>

      <Chips label="종류" options={FILTERS} value={filter} onChange={setFilter} />

      {query.isPending && <p className={page.empty}>불러오는 중…</p>}

      {empty && (
        <div className={styles.empty}>
          <p>아직 기록이 없어요</p>
          <button type="button" onClick={() => setAdding(true)}>
            + 기록
          </button>
        </div>
      )}

      {days.map((d) => (
        <section key={d.date} className={styles.day}>
          <h2 className={page.sectionTitle}>
            {d.date === today ? '오늘 · ' : ''}
            {formatDateKo(d.date)}
          </h2>
          <ul className={`${page.card} ${page.list}`}>
            {d.list.map((r) => (
              <li key={r.key}>
                <RecordRow
                  to={r.to}
                  time={hm(r.at)}
                  dot={r.kind === 'glucose' && r.value?.tone === 'HIGH' ? 'high' : r.kind}
                  title={r.title}
                  sub={r.sub}
                  value={r.value}
                />
              </li>
            ))}
          </ul>
        </section>
      ))}

      {query.isSuccess && !empty && days.length === 0 && hasNextPage && (
        <p className={page.empty}>최근 7일에는 기록이 없어요</p>
      )}

      <div ref={sentinel} />
      {hasNextPage && (
        <button
          type="button"
          className={styles.more}
          onClick={() => void fetchNextPage()}
          disabled={isFetchingNextPage}
        >
          {isFetchingNextPage ? '불러오는 중…' : '7일 더 보기'}
        </button>
      )}

      <button type="button" className={page.fab} onClick={() => setAdding(true)}>
        + 기록
      </button>
      {adding && <AddSheet onClose={() => setAdding(false)} />}
    </main>
  );
}
