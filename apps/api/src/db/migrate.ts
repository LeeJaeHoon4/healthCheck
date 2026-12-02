import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL이 필요합니다');

// apps/api에서 실행하는 것을 기준으로 한다. 컨테이너에서는 MIGRATIONS_DIR로 지정
const migrationsFolder = process.env.MIGRATIONS_DIR ?? 'drizzle';

const client = postgres(url, { max: 1, onnotice: () => {} });
await migrate(drizzle(client), { migrationsFolder });
await client.end();
console.log('마이그레이션 완료');
