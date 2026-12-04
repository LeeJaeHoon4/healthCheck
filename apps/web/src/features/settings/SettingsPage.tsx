import { DEFAULT_TARGETS, formatDateKo, PasswordChangeInput } from '@hc/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { Button } from '../../components/Button';
import { formStyles as f } from '../../components/FormPage';
import page from '../../components/layout/page.module.css';
import { Sheet } from '../../components/Sheet';
import { useToast } from '../../components/Toast';
import { api } from '../../lib/api';
import { type Me, useLogout, useMe } from '../../lib/auth';
import { type Settings, useMedications, useSettings } from '../../lib/records';
import { usePushState } from '../pwa/push';
import { errorMessage } from '../useRecordActions';
import { Group, LinkRow, Row, Stepper, TimeSelect, Toggle } from './parts';
import styles from './Settings.module.css';

const TIMEZONES = [
  ['Asia/Seoul', '한국 (서울)'],
  ['Asia/Tokyo', '일본 (도쿄)'],
  ['Asia/Shanghai', '중국 (상하이)'],
  ['America/Los_Angeles', '미국 서부'],
  ['America/New_York', '미국 동부'],
  ['Europe/London', '영국 (런던)'],
  ['UTC', 'UTC'],
] as const;

/** SCR-07 설정. 바꾸면 바로 저장되고 저장 버튼은 없다 */
export function SettingsPage() {
  const me = useMe();
  const settings = useSettings();
  const meds = useMedications();
  const visits = useQuery({
    queryKey: ['visits'],
    queryFn: () => api<{ visits: { id: number; visitDate: string }[] }>('/api/visits'),
    select: (d) => d.visits,
  });
  const qc = useQueryClient();
  const toast = useToast();
  const logout = useLogout();
  const push = usePushState();
  const [pwOpen, setPwOpen] = useState(false);

  const save = useMutation({
    mutationFn: (s: Settings) =>
      api<{ settings: Settings }>('/api/settings', { method: 'PUT', body: JSON.stringify(s) }),
    onMutate: async (s) => {
      await qc.cancelQueries({ queryKey: ['settings'] });
      const prev = qc.getQueryData(['settings']);
      qc.setQueryData(['settings'], { settings: s });
      return { prev };
    },
    onError: (e, _s, ctx) => {
      qc.setQueryData(['settings'], ctx?.prev);
      toast(errorMessage(e));
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ['settings'] });
      void qc.invalidateQueries({ queryKey: ['today'] });
      void qc.invalidateQueries({ queryKey: ['report'] });
    },
  });

  const tz = useMutation({
    mutationFn: (timezone: string) =>
      api<{ user: Me }>('/api/me', { method: 'PATCH', body: JSON.stringify({ timezone }) }),
    onSuccess: ({ user }) => {
      qc.setQueryData(['me'], user);
      void qc.invalidateQueries();
      toast('시간대를 바꿨어요');
    },
    onError: (e) => toast(errorMessage(e)),
  });

  const s = settings.data;
  const set = (patch: Partial<Settings>) => s && save.mutate({ ...s, ...patch });
  const lastVisit = visits.data?.[0]?.visitDate;
  const isDemo = me.data?.isDemo === true;
  const alarmNotice =
    !isDemo && (!push.standalone || push.permission !== 'granted' || !push.subscribed);

  return (
    <main className={page.page}>
      <header className={page.head}>
        <h1 className={page.title}>설정</h1>
      </header>

      {s && (
        <>
          <Group title="목표값">
            <Row label="공복 목표">
              <Stepper
                value={s.targetFasting}
                min={50}
                max={200}
                unit="mg/dL"
                onChange={(v) => set({ targetFasting: v })}
              />
            </Row>
            <Row label="식후 2시간 목표">
              <Stepper
                value={s.targetPost}
                min={50}
                max={300}
                unit="mg/dL"
                onChange={(v) => set({ targetPost: v })}
              />
            </Row>
            <Row
              label={
                <>
                  허용 폭
                  {s.tolerance === DEFAULT_TARGETS.tolerance && (
                    <span className={styles.badge}>확인 필요</span>
                  )}
                </>
              }
              hint="목표 ± 이 값까지 정상으로 봐요. 의사에게 확인해 주세요"
            >
              <Stepper
                value={s.tolerance}
                min={0}
                max={100}
                onChange={(v) => set({ tolerance: v })}
              />
            </Row>
            <Row label="저혈당 기준" hint="이 값 미만이면 주황색">
              <Stepper
                value={s.hypoThreshold}
                min={40}
                max={100}
                onChange={(v) => set({ hypoThreshold: v })}
              />
            </Row>
          </Group>

          <Group
            title="알림"
            extra={
              isDemo ? (
                <div className={styles.notice}>
                  <span>체험 계정은 알림을 받을 수 없어요. 시각 설정은 바꿔 볼 수 있어요.</span>
                </div>
              ) : (
                alarmNotice && (
                  <div className={styles.notice}>
                    <span>
                      {!push.standalone
                        ? '알림을 받으려면 홈 화면에 앱을 설치해야 해요.'
                        : push.permission === 'denied'
                          ? '알림이 꺼져 있어요. 휴대폰 설정에서 이 앱의 알림을 켜 주세요.'
                          : '아직 알림을 허용하지 않았어요.'}
                    </span>
                    <Link to="/welcome">설정 방법</Link>
                  </div>
                )
              )
            }
          >
            <Row label="공복·아침 기록" hint="공복 혈당·아침 약·아침 메뉴">
              <TimeSelect
                label="공복·아침 알림 시각"
                value={s.alarmFastingAt}
                disabled={!s.alarmFastingOn}
                onChange={(v) => set({ alarmFastingAt: v })}
              />
              <Toggle
                label="공복·아침 알림"
                checked={s.alarmFastingOn}
                onChange={(v) => set({ alarmFastingOn: v })}
              />
            </Row>
            <Row label="점심 메뉴">
              <TimeSelect
                label="점심 메뉴 알림 시각"
                value={s.alarmLunchMenuAt}
                disabled={!s.alarmLunchMenuOn}
                onChange={(v) => set({ alarmLunchMenuAt: v })}
              />
              <Toggle
                label="점심 메뉴 알림"
                checked={s.alarmLunchMenuOn}
                onChange={(v) => set({ alarmLunchMenuOn: v })}
              />
            </Row>
            <Row label="점심 식후 혈당">
              <TimeSelect
                label="점심 식후 알림 시각"
                value={s.alarmLunchPostAt}
                disabled={!s.alarmLunchPostOn}
                onChange={(v) => set({ alarmLunchPostAt: v })}
              />
              <Toggle
                label="점심 식후 알림"
                checked={s.alarmLunchPostOn}
                onChange={(v) => set({ alarmLunchPostOn: v })}
              />
            </Row>
            <Row label="저녁 식후 혈당" hint="저녁 식사 시각 + 2시간">
              <Toggle
                label="저녁 식후 알림"
                checked={s.alarmDinnerPostOn}
                onChange={(v) => set({ alarmDinnerPostOn: v })}
              />
            </Row>
            <Row label="저녁 약 누락" hint="저녁 약을 기록하지 않았을 때만">
              <TimeSelect
                label="저녁 약 누락 알림 시각"
                value={s.alarmDinnerMedAt}
                disabled={!s.alarmDinnerMedOn}
                onChange={(v) => set({ alarmDinnerMedAt: v })}
              />
              <Toggle
                label="저녁 약 누락 알림"
                checked={s.alarmDinnerMedOn}
                onChange={(v) => set({ alarmDinnerMedOn: v })}
              />
            </Row>
            {push.subscribed && (
              <Row label="알림 시험 보내기">
                <button
                  type="button"
                  className={styles.value}
                  style={{
                    border: 0,
                    background: 'none',
                    color: 'var(--color-primary)',
                    fontWeight: 700,
                  }}
                  onClick={() =>
                    api('/api/push/test', { method: 'POST' })
                      .then(() => toast('알림을 보냈어요'))
                      .catch((e) => toast(errorMessage(e)))
                  }
                >
                  보내기
                </button>
              </Row>
            )}
          </Group>
        </>
      )}

      <Group title="약과 진료">
        <LinkRow
          to="/settings/meds"
          label="약 목록"
          value={meds.data ? `${meds.data.length}개` : undefined}
        />
        <LinkRow
          to="/settings/visits"
          label="진료일"
          value={lastVisit ? formatDateKo(lastVisit) : '없음'}
        />
      </Group>

      <Group title="계정">
        <Row label="아이디">
          <span className={styles.value}>{me.data?.loginId}</span>
        </Row>
        <Row label="시간대">
          <select
            className={styles.select}
            value={me.data?.timezone ?? 'Asia/Seoul'}
            disabled={isDemo}
            onChange={(e) => tz.mutate(e.target.value)}
          >
            {TIMEZONES.some(([v]) => v === me.data?.timezone) || !me.data ? null : (
              <option value={me.data.timezone}>{me.data.timezone}</option>
            )}
            {TIMEZONES.map(([v, label]) => (
              <option key={v} value={v}>
                {label}
              </option>
            ))}
          </select>
        </Row>
        {!isDemo && (
          <div className={styles.row}>
            <button type="button" className={styles.plain} onClick={() => setPwOpen(true)}>
              비밀번호 변경
            </button>
          </div>
        )}
        {me.data?.role === 'ADMIN' && <LinkRow to="/settings/users" label="사용자 관리" />}
        <div className={styles.row}>
          <button
            type="button"
            className={styles.danger}
            onClick={() => logout.mutate()}
            disabled={logout.isPending}
          >
            로그아웃
          </button>
        </div>
      </Group>

      {pwOpen && <PasswordSheet onClose={() => setPwOpen(false)} />}
    </main>
  );
}

function PasswordSheet({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState<string | null>(null);
  const change = useMutation({
    mutationFn: () =>
      api('/api/me/password', { method: 'POST', body: JSON.stringify({ current, next }) }),
    onSuccess: () => {
      toast('비밀번호를 바꿨어요. 다른 기기는 다시 로그인해야 해요');
      onClose();
    },
    onError: (e) => setError(errorMessage(e)),
  });

  const submit = () => {
    const r = PasswordChangeInput.safeParse({ current, next });
    if (!r.success) return setError(r.error.issues[0]?.message ?? '입력을 확인해 주세요');
    if (next !== again) return setError('새 비밀번호가 서로 달라요');
    setError(null);
    change.mutate();
  };

  return (
    <Sheet title="비밀번호 변경" onClose={onClose}>
      <div className={styles.form}>
        <label className={styles.label}>
          지금 비밀번호
          <input
            className={f.input}
            type="password"
            autoComplete="current-password"
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
          />
        </label>
        <label className={styles.label}>
          새 비밀번호 (8자 이상)
          <input
            className={f.input}
            type="password"
            autoComplete="new-password"
            value={next}
            onChange={(e) => setNext(e.target.value)}
          />
        </label>
        <label className={styles.label}>
          새 비밀번호 확인
          <input
            className={f.input}
            type="password"
            autoComplete="new-password"
            value={again}
            onChange={(e) => setAgain(e.target.value)}
          />
        </label>
        {error && <p className={f.error}>{error}</p>}
        <Button onClick={submit} disabled={change.isPending || !current || !next}>
          바꾸기
        </Button>
      </div>
    </Sheet>
  );
}
