/**
 * 웹 푸시 구독. 아이폰은 홈 화면에 설치한 앱에서만, 그리고 버튼을 누른 직후에만 권한을 물을 수 있다.
 */
import { useEffect, useState } from 'react';
import { api } from '../../lib/api';
import { isStandalone } from './install';

export const pushSupported = () =>
  typeof window !== 'undefined' &&
  'serviceWorker' in navigator &&
  'PushManager' in window &&
  'Notification' in window;

function b64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

async function saveSubscription(sub: PushSubscription) {
  const json = sub.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } };
  await api('/api/push/subscriptions', {
    method: 'POST',
    body: JSON.stringify({ endpoint: json.endpoint, keys: json.keys }),
  });
}

async function serverKey(): Promise<string | null> {
  return (await api<{ publicKey: string | null }>('/api/push/public-key')).publicKey;
}

/** 버튼에서 부른다: 권한을 묻고 구독해 서버에 저장 */
export async function enablePush(): Promise<'granted' | 'denied' | 'unsupported' | 'no-key'> {
  if (!pushSupported()) return 'unsupported';
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return 'denied';
  const key = await serverKey();
  if (!key) return 'no-key';
  const reg = await navigator.serviceWorker.ready;
  const sub =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: b64ToBytes(key),
    }));
  await saveSubscription(sub);
  return 'granted';
}

/**
 * 앱을 열 때마다: 이미 허용했으면 구독을 서버에 다시 알린다.
 * 서버가 만료된 구독(410)을 지웠어도 여기서 다시 등록된다.
 */
export async function refreshPush() {
  if (!pushSupported() || Notification.permission !== 'granted') return;
  const key = await serverKey().catch(() => null);
  if (!key) return;
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: b64ToBytes(key),
    });
  }
  await saveSubscription(sub);
}

export interface PushState {
  supported: boolean;
  standalone: boolean;
  permission: NotificationPermission | 'unsupported';
  subscribed: boolean;
}

export function usePushState(): PushState & { refresh: () => void } {
  const [state, setState] = useState<PushState>(() => ({
    supported: pushSupported(),
    standalone: typeof window !== 'undefined' && isStandalone(),
    permission: pushSupported() ? Notification.permission : 'unsupported',
    subscribed: false,
  }));
  const [n, setN] = useState(0);
  useEffect(() => {
    let alive = true;
    if (!pushSupported() || !navigator.serviceWorker.controller) return;
    void navigator.serviceWorker.ready
      .then((r) => r.pushManager.getSubscription())
      .then((sub) => {
        if (alive) {
          setState((s) => ({ ...s, permission: Notification.permission, subscribed: !!sub }));
        }
      });
    return () => {
      alive = false;
    };
  }, [n]);
  return { ...state, refresh: () => setN((x) => x + 1) };
}
