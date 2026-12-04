import { buildApp } from './app';
import { createDb } from './db/client';
import { loadEnv } from './env';
import { notifierHeartbeat, startNotifier } from './jobs/notifier';
import { startDemoReset } from './modules/demo/service';
import { webPushSender } from './modules/push/service';

const env = loadEnv();
const { db, ping, close } = createDb(env.DATABASE_URL);

const vapid =
  env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY
    ? {
        publicKey: env.VAPID_PUBLIC_KEY,
        privateKey: env.VAPID_PRIVATE_KEY,
        subject: env.VAPID_SUBJECT,
      }
    : null;
const send = vapid ? webPushSender(vapid) : null;
const demo =
  env.DEMO_LOGIN_ID && env.DEMO_PASSWORD
    ? { loginId: env.DEMO_LOGIN_ID, password: env.DEMO_PASSWORD }
    : null;

const app = await buildApp(
  {
    db,
    ping,
    cookieSecure: env.NODE_ENV === 'production',
    push: { publicKey: vapid?.publicKey ?? null, send },
    demo,
    notifier: () => ({
      enabled: !!send && env.NOTIFIER === 'on',
      lastRunAt: notifierHeartbeat.lastRunAt,
    }),
  },
  {
    logger: { level: env.NODE_ENV === 'production' ? 'info' : 'debug' },
    trustProxy: true, // Caddy 뒤에서 실행
  },
);

const stopNotifier = send && env.NOTIFIER === 'on' ? startNotifier(db, send, app.log) : undefined;
if (!send) app.log.warn('VAPID 키가 없어 푸시 알림을 보내지 않습니다');
const stopDemo = demo ? startDemoReset(db, demo, app.log) : undefined;

const shutdown = async () => {
  stopNotifier?.();
  stopDemo?.();
  await app.close();
  await close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

await app.listen({ port: env.PORT, host: '0.0.0.0' });
