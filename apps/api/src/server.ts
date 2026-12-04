import { buildApp } from './app';
import { createDb } from './db/client';
import { loadEnv } from './env';

const env = loadEnv();
const { db, ping, close } = createDb(env.DATABASE_URL);

const app = await buildApp(
  { db, ping, cookieSecure: env.NODE_ENV === 'production' },
  {
    logger: { level: env.NODE_ENV === 'production' ? 'info' : 'debug' },
    trustProxy: true, // Caddy 뒤에서 실행
  },
);

const shutdown = async () => {
  await app.close();
  await close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

await app.listen({ port: env.PORT, host: '0.0.0.0' });
