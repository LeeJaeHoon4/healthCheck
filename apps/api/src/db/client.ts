import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema';

export function createDb(url: string) {
  const client = postgres(url, { max: 5 });
  const db = drizzle(client, { schema });
  return {
    db,
    /** /healthz 용 DB 연결 확인 */
    ping: async () => {
      await db.execute(sql`select 1`);
    },
    close: () => client.end(),
  };
}

export type Db = ReturnType<typeof createDb>['db'];
