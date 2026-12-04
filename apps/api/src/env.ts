import { z } from 'zod';

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  DATABASE_URL: z.string().url(),
  SESSION_SECRET: z.string().min(32),
  // 웹 푸시(VAPID). 없으면 알림 없이 돈다. 만들기: node dist/cli/vapid-keys.js
  VAPID_PUBLIC_KEY: z
    .string()
    .optional()
    .transform((v) => v || undefined),
  VAPID_PRIVATE_KEY: z
    .string()
    .optional()
    .transform((v) => v || undefined),
  /** 푸시 서비스가 연락할 주소 (https:// 또는 mailto:) */
  VAPID_SUBJECT: z.string().default('mailto:admin@example.com'),
  /** off면 알림 스케줄러를 돌리지 않는다 (API를 여러 대 띄울 때도 켜 둬도 된다: SKIP LOCKED) */
  NOTIFIER: z.enum(['on', 'off']).default('on'),
  /** 체험 계정. 둘 다 있으면 계정을 만들고 매일 04시(서울)에 예시 기록으로 되돌린다 */
  DEMO_LOGIN_ID: z
    .string()
    .optional()
    .transform((v) => v || undefined),
  DEMO_PASSWORD: z
    .string()
    .optional()
    .transform((v) => v || undefined),
});

export type Env = z.infer<typeof EnvSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = EnvSchema.safeParse(source);
  if (!parsed.success) {
    const fields = parsed.error.issues.map((i) => i.path.join('.')).join(', ');
    throw new Error(`환경 변수가 잘못되었습니다: ${fields}`);
  }
  return parsed.data;
}
