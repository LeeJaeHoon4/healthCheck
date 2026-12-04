/**
 * 계정 만들기 (공개 가입이 없어서 서버에서 직접 만든다)
 *
 *   docker compose exec api node dist/cli/create-user.js --login-id ljh --admin
 *
 * 비밀번호는 화면에 보이지 않게 입력받는다.
 */
import { DEFAULT_TIMEZONE } from '@hc/shared';
import { createInterface } from 'node:readline';
import { parseArgs } from 'node:util';
import { createDb } from '../db/client';
import { createUser } from '../modules/auth/service';

const { values } = parseArgs({
  options: {
    'login-id': { type: 'string' },
    admin: { type: 'boolean', default: false },
    timezone: { type: 'string', default: DEFAULT_TIMEZONE },
  },
});

const loginId = values['login-id'];
if (!loginId) {
  console.error('사용법: create-user --login-id <아이디> [--admin] [--timezone Asia/Seoul]');
  process.exit(1);
}

// 입력을 화면에 보이지 않게 받는다. 줄을 버퍼링하는 이터레이터라 빠르게 붙여 넣어도 줄을 잃지 않는다
const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
(rl as unknown as { _writeToOutput: (s: string) => void })._writeToOutput = () => {};
const lines = rl[Symbol.asyncIterator]();
async function askHidden(question: string): Promise<string> {
  process.stdout.write(question);
  const { value } = await lines.next();
  process.stdout.write('\n');
  return typeof value === 'string' ? value : '';
}

const password = await askHidden('비밀번호(8자 이상): ');
const again = await askHidden('비밀번호 확인: ');
rl.close();
if (password.length < 8) {
  console.error('비밀번호는 8자 이상이어야 합니다');
  process.exit(1);
}
if (password !== again) {
  console.error('비밀번호가 서로 다릅니다');
  process.exit(1);
}

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL이 필요합니다');
const { db, close } = createDb(url);
try {
  const user = await createUser(db, {
    loginId,
    password,
    role: values.admin ? 'ADMIN' : 'USER',
    timezone: values.timezone,
  });
  console.log(`계정을 만들었습니다: ${user.loginId} (${user.role}, ${user.timezone})`);
} finally {
  await close();
}
