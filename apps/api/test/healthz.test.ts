import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';

describe('GET /healthz', () => {
  it('DB가 응답하면 200', async () => {
    const app = buildApp({ ping: async () => {} });
    const res = await app.inject({ method: 'GET', url: '/healthz' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ok', db: 'ok' });
  });

  it('DB가 죽으면 503', async () => {
    const app = buildApp({
      ping: async () => {
        throw new Error('connection refused');
      },
    });
    const res = await app.inject({ method: 'GET', url: '/healthz' });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toEqual({ status: 'error', db: 'down' });
  });
});
