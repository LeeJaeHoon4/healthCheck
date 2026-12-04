import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Fragment, type ReactNode, StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, Navigate, RouterProvider, useLocation } from 'react-router';
import { ToastProvider } from './components/Toast';
import { GlucosePage } from './features/glucose/GlucosePage';
import { MealPage } from './features/meal/MealPage';
import { MedicationsPage } from './features/meds/MedicationsPage';
import { MedsPage } from './features/meds/MedsPage';
import { MemoPage } from './features/memo/MemoPage';
import { MorningFlow } from './features/MorningFlow';
import './features/pwa/install'; // 설치 요청 이벤트를 앱 시작 직후에 잡는다
import { refreshPush } from './features/pwa/push';
import { WelcomePage } from './features/pwa/WelcomePage';
import { RecordsPage } from './features/records/RecordsPage';
import { ReportPage } from './features/report/ReportPage';
import { SettingsPage } from './features/settings/SettingsPage';
import { UsersPage } from './features/settings/UsersPage';
import { VisitsPage } from './features/settings/VisitsPage';
import { TabLayout } from './components/layout/TabLayout';
import { HomePage } from './routes/HomePage';
import { LoginPage } from './routes/LoginPage';
import { RequireAuth } from './routes/RequireAuth';
import './styles/tokens.css';

const queryClient = new QueryClient({
  defaultOptions: { queries: { refetchOnWindowFocus: true, retry: 1 } },
});

/** 주소가 바뀌면 입력 화면 상태를 새로 만든다 (예: 다른 기록의 수정 화면으로 이동) */
function ByPath({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  return <Fragment key={pathname}>{children}</Fragment>;
}

const router = createBrowserRouter([
  { path: '/login', element: <LoginPage /> },
  {
    element: <RequireAuth />,
    children: [
      {
        element: <TabLayout />,
        children: [
          { path: '/', element: <HomePage /> },
          { path: '/records', element: <RecordsPage /> },
          { path: '/report', element: <ReportPage /> },
          { path: '/settings', element: <SettingsPage /> },
        ],
      },
      { path: '/welcome', element: <WelcomePage /> },
      { path: '/settings/visits', element: <VisitsPage /> },
      { path: '/settings/users', element: <UsersPage /> },
      { path: '/flow/morning', element: <MorningFlow /> },
      // 입력 (SCR-02·03·04·11)
      {
        path: '/new/glucose',
        element: (
          <ByPath>
            <GlucosePage />
          </ByPath>
        ),
      },
      {
        path: '/new/meds',
        element: (
          <ByPath>
            <MedsPage />
          </ByPath>
        ),
      },
      {
        path: '/new/meal',
        element: (
          <ByPath>
            <MealPage />
          </ByPath>
        ),
      },
      {
        path: '/new/memo',
        element: (
          <ByPath>
            <MemoPage />
          </ByPath>
        ),
      },
      // 수정 (SCR-12)
      {
        path: '/edit/glucose/:id',
        element: (
          <ByPath>
            <GlucosePage />
          </ByPath>
        ),
      },
      {
        path: '/edit/meds/:date/:slot',
        element: (
          <ByPath>
            <MedsPage />
          </ByPath>
        ),
      },
      {
        path: '/edit/meal/:id',
        element: (
          <ByPath>
            <MealPage />
          </ByPath>
        ),
      },
      {
        path: '/edit/memo/:id',
        element: (
          <ByPath>
            <MemoPage />
          </ByPath>
        ),
      },
      { path: '/settings/meds', element: <MedicationsPage /> },
    ],
  },
  { path: '*', element: <Navigate to="/" replace /> },
]);

const root = document.getElementById('root');
if (!root) throw new Error('#root가 없습니다');

createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <RouterProvider router={router} />
      </ToastProvider>
    </QueryClientProvider>
  </StrictMode>,
);

// 서비스 워커 등록(운영 빌드에서만). 앱 설치와 이후 푸시 알림에 필요하다
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js', { scope: '/' })
      .then((reg) => {
        void refreshPush();
        // 앱으로 돌아올 때마다 새 버전이 배포됐는지 확인
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') void reg.update().catch(() => {});
        });
      })
      .catch(() => {});
  });

  // 새 버전 서비스 워커가 자리를 잡으면 새 화면으로 다시 연다.
  // 예전 화면이 새 서버와 어긋나지 않게(배포 직후 예전 버튼이 남는 문제). 입력 중이면 입력 화면을 벗어날 때까지 기다린다
  let hasController = !!navigator.serviceWorker.controller;
  const isForm = (path: string) => /^\/(new|edit|welcome)\b/.test(path);
  let pendingReload = false;
  const reload = () => {
    if (isForm(router.state.location.pathname)) {
      pendingReload = true;
      return;
    }
    window.location.reload();
  };
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    // 처음 설치되어 이 화면을 맡게 된 것이면 다시 열 필요 없음. 그 뒤의 교체(새 버전)만
    if (hasController) reload();
    hasController = true;
  });
  router.subscribe((state) => {
    if (pendingReload && !isForm(state.location.pathname)) window.location.reload();
  });
  // 알림을 눌렀는데 창 이동이 안 되는 브라우저: 서비스 워커가 보낸 주소로 이동
  navigator.serviceWorker.addEventListener(
    'message',
    (e: MessageEvent<{ type?: string; url?: string }>) => {
      if (e.data?.type === 'navigate' && e.data.url)
        void router.navigate(new URL(e.data.url).pathname + new URL(e.data.url).search);
    },
  );
}
