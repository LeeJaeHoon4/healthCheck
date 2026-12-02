import Fastify, { type FastifyServerOptions } from 'fastify';

export interface AppDeps {
  /** DB 연결 확인. 실패하면 throw */
  ping: () => Promise<void>;
}

export function buildApp(deps: AppDeps, opts: FastifyServerOptions = {}) {
  const app = Fastify(opts);

  app.get('/healthz', async (_req, reply) => {
    try {
      await deps.ping();
      return { status: 'ok', db: 'ok' };
    } catch (err) {
      app.log.error({ err }, 'DB 연결 확인 실패');
      return reply.code(503).send({ status: 'error', db: 'down' });
    }
  });

  return app;
}
