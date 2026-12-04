import { NavLink, Outlet } from 'react-router';
import { useMe } from '../../lib/auth';
import styles from './TabLayout.module.css';

const TABS = [
  { to: '/', label: '홈', icon: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z' },
  { to: '/records', label: '기록', icon: 'M5 4h14v16H5zM8 8h8M8 12h8M8 16h5' },
  { to: '/report', label: '리포트', icon: 'M4 20V10M10 20V4M16 20v-7M22 20H2' },
  {
    to: '/settings',
    label: '설정',
    icon: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM4 12h2M18 12h2M12 4v2M12 18v2M6.3 6.3l1.4 1.4M16.3 16.3l1.4 1.4M6.3 17.7l1.4-1.4M16.3 7.7l1.4-1.4',
  },
] as const;

/** 하단 탭 4개(홈·기록·리포트·설정)가 있는 화면 틀 */
export function TabLayout() {
  const me = useMe();
  return (
    <>
      {me.data?.isDemo && (
        <div className={styles.demo} role="note">
          체험 계정이에요 · 매일 새벽 4시에 처음 상태로 돌아가요
        </div>
      )}
      <Outlet />
      <nav className={styles.bar} aria-label="주요 메뉴">
        {TABS.map((t) => (
          <NavLink
            key={t.to}
            to={t.to}
            end={t.to === '/'}
            className={({ isActive }) => `${styles.tab} ${isActive ? styles.active : ''}`}
          >
            <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
              <path
                d={t.icon}
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            </svg>
            {t.label}
          </NavLink>
        ))}
      </nav>
    </>
  );
}
