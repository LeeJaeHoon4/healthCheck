/// <reference lib="webworker" />
import { clientsClaim } from 'workbox-core';
import {
  cleanupOutdatedCaches,
  createHandlerBoundToURL,
  precacheAndRoute,
} from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';

declare const self: ServiceWorkerGlobalScope;

// 앱 껍데기(HTML·JS·CSS·아이콘)만 미리 저장한다. API 응답은 저장하지 않는다(오프라인 입력은 2차)
precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();

// 화면 주소로 직접 들어와도(/login 등) 저장된 index.html을 보여 준다. /api와 /healthz는 제외
registerRoute(
  new NavigationRoute(createHandlerBoundToURL('/index.html'), {
    denylist: [/^\/api\//, /^\/healthz/],
  }),
);

self.skipWaiting();
clientsClaim();

// ---------- 웹 푸시 ----------
interface PushData {
  title: string;
  body: string;
  url: string;
  tag: string;
}

self.addEventListener('push', (event) => {
  let data: PushData;
  try {
    data = event.data?.json() as PushData;
  } catch {
    data = { title: '혈당·식단 기록', body: event.data?.text() ?? '', url: '/', tag: 'hc' };
  }
  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      tag: data.tag,
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      data: { url: data.url },
    }),
  );
});

// 알림을 누르면 알림에 담긴 화면을 연다. 앱이 열려 있으면 그 창에서 이동
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(
    (event.notification.data as { url?: string } | null)?.url ?? '/',
    self.location.origin,
  ).href;
  event.waitUntil(
    (async () => {
      const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const win = wins.find((w) => new URL(w.url).origin === self.location.origin);
      if (win) {
        await win.focus();
        await win.navigate(url).catch(() => win.postMessage({ type: 'navigate', url }));
        return;
      }
      await self.clients.openWindow(url);
    })(),
  );
});
