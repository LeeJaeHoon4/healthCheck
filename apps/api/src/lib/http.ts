import type { FastifyReply } from 'fastify';
import { z } from 'zod';

/** zod로 검사하고, 실패하면 400을 보내고 null을 돌려준다 */
export function parse<T extends z.ZodType>(
  schema: T,
  data: unknown,
  reply: FastifyReply,
): z.output<T> | null {
  const r = schema.safeParse(data);
  if (r.success) return r.data;
  const first = r.error.issues[0];
  void reply.code(400).send({
    code: 'VALIDATION',
    message: first?.message ?? '입력값을 확인해 주세요',
    field: first?.path.join('.') || undefined,
  });
  return null;
}

export function badRequest(reply: FastifyReply, message: string, field?: string) {
  return reply.code(400).send({ code: 'VALIDATION', message, field });
}

export function notFound(reply: FastifyReply) {
  return reply.code(404).send({ code: 'NOT_FOUND', message: '기록을 찾을 수 없어요' });
}

export function conflict(reply: FastifyReply, code: string, message: string, extra = {}) {
  return reply.code(409).send({ code, message, ...extra });
}

export const IdParams = z.object({ id: z.coerce.number().int().positive() });

const DateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, '날짜 형식은 YYYY-MM-DD예요');
export const DateRangeQuery = z
  .object({ from: DateStr, to: DateStr })
  .refine((q) => q.from <= q.to, { message: '시작일이 종료일보다 늦어요' })
  .refine((q) => (Date.parse(q.to) - Date.parse(q.from)) / 86400000 <= 400, {
    message: '기간은 400일까지 조회할 수 있어요',
  });
export { DateStr };

/** PostgreSQL 유니크 제약 위반인지 (drizzle이 감싼 오류 포함) */
export function isUniqueViolation(err: unknown): boolean {
  let e: unknown = err;
  for (let i = 0; i < 3 && e; i++) {
    if (typeof e === 'object' && e !== null && 'code' in e && e.code === '23505') return true;
    e = typeof e === 'object' && e !== null && 'cause' in e ? e.cause : undefined;
  }
  return false;
}
