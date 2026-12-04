import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import type { Db } from '../src/db/client';

// /healthz는 DB 쿼리를 쓰지 않으므로 가짜 db로 충분하다
const fakeDb = {} as Db;

describe('GET /healthz', () => {
  it('DB가 응답하면 200', async () => {
    const app = await buildApp({ db: fakeDb, ping: async () => {}, cookieSecure: false });
    const res = await app.inject({ method: 'GET', url: '/healthz' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ok', db: 'ok' });
  });

  it('DB가 죽으면 503', async () => {
    const app = await buildApp({
      db: fakeDb,
      ping: async () => {
        throw new Error('connection refused');
      },
      cookieSecure: false,
    });
    const res = await app.inject({ method: 'GET', url: '/healthz' });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toEqual({ status: 'error', db: 'down' });
  });
});
