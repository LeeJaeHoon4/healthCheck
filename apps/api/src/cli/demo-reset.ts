/**
 * 체험 계정을 지금 바로 처음 상태로 되돌린다 (보통은 API가 매일 04시에 자동으로 한다):
 *   docker compose exec api node dist/cli/demo-reset.js
 */
import { createDb } from '../db/client';
import { loadEnv } from '../env';
import { resetDemo } from '../modules/demo/service';

const env = loadEnv();
if (!env.DEMO_LOGIN_ID || !env.DEMO_PASSWORD) {
  console.error('.env에 DEMO_LOGIN_ID와 DEMO_PASSWORD를 넣어 주세요');
  process.exit(1);
}
const { db, close } = createDb(env.DATABASE_URL);
await resetDemo(db, { loginId: env.DEMO_LOGIN_ID, password: env.DEMO_PASSWORD });
await close();
console.log(`체험 계정 ${env.DEMO_LOGIN_ID}을(를) 처음 상태로 되돌렸습니다`);
