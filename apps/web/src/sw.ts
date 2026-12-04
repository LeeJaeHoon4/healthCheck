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

// M6: push / notificationclick 처리 추가 예정
