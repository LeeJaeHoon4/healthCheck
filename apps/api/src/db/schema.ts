/**
 * DB 스키마 — 상세 기능 정의서 '데이터 모델'의 테이블 11개.
 * - 시각은 모두 timestamptz(UTC 저장), record_date는 사용자 시간대 기준 날짜
 * - 기록 테이블은 deleted_at으로 소프트 삭제(5초 되돌리기)
 */
import {
  DEFAULT_TARGETS,
  DEFAULT_TIMEZONE,
  GLUCOSE_SLOTS,
  MEAL_TYPES,
  MEDICATION_KINDS,
  MEDICATION_SLOTS,
  NOTIFICATION_KINDS,
  NOTIFICATION_STATUSES,
  USER_ROLES,
} from '@hc/shared';
import { sql } from 'drizzle-orm';
import {
  bigint,
  bigserial,
  boolean,
  date,
  index,
  integer,
  pgEnum,
  pgTable,
  smallint,
  text,
  time,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const userRole = pgEnum('user_role', USER_ROLES);
export const glucoseSlot = pgEnum('glucose_slot', GLUCOSE_SLOTS);
export const mealType = pgEnum('meal_type', MEAL_TYPES);
export const medicationKind = pgEnum('medication_kind', MEDICATION_KINDS);
export const medicationSlot = pgEnum('medication_slot', MEDICATION_SLOTS);
export const notificationKind = pgEnum('notification_kind', NOTIFICATION_KINDS);
export const notificationStatus = pgEnum('notification_status', NOTIFICATION_STATUSES);

const tz = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });
const createdAt = () => tz('created_at').notNull().defaultNow();
const updatedAt = () =>
  tz('updated_at')
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());
const userId = () =>
  bigint('user_id', { mode: 'number' })
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' });

// ---------- 계정 ----------
export const users = pgTable('users', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  loginId: text('login_id').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  role: userRole('role').notNull().default('USER'),
  timezone: text('timezone').notNull().default(DEFAULT_TIMEZONE),
  failedLoginCount: smallint('failed_login_count').notNull().default(0),
  lockedUntil: tz('locked_until'),
  active: boolean('active').notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const sessions = pgTable(
  'sessions',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    userId: userId(),
    tokenHash: text('token_hash').notNull().unique(),
    expiresAt: tz('expires_at').notNull(),
    userAgent: text('user_agent'),
    createdAt: createdAt(),
  },
  (t) => [index('sessions_user_idx').on(t.userId)],
);

// ---------- 기록 ----------
export const meals = pgTable(
  'meals',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    userId: userId(),
    type: mealType('type').notNull(),
    eatenAt: tz('eaten_at').notNull(),
    menu: text('menu').notNull().default(''),
    /** 저녁 '안 먹음' */
    skipped: boolean('skipped').notNull().default(false),
    recordDate: date('record_date', { mode: 'string' }).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: tz('deleted_at'),
  },
  (t) => [
    index('meals_user_date_idx').on(t.userId, t.recordDate),
    // 간식을 뺀 끼니는 하루 1번
    uniqueIndex('meals_one_per_day_uq')
      .on(t.userId, t.recordDate, t.type)
      .where(sql`${t.deletedAt} is null and ${t.type} <> 'SNACK'`),
  ],
);

export const glucoseReadings = pgTable(
  'glucose_readings',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    userId: userId(),
    value: smallint('value').notNull(),
    slot: glucoseSlot('slot').notNull(),
    measuredAt: tz('measured_at').notNull(),
    mealId: bigint('meal_id', { mode: 'number' }).references(() => meals.id, {
      onDelete: 'set null',
    }),
    recordDate: date('record_date', { mode: 'string' }).notNull(),
    memo: text('memo'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: tz('deleted_at'),
  },
  (t) => [index('glucose_user_date_idx').on(t.userId, t.recordDate)],
);

export const medications = pgTable(
  'medications',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    userId: userId(),
    name: text('name').notNull(),
    kind: medicationKind('kind').notNull(),
    morning: boolean('morning').notNull().default(false),
    evening: boolean('evening').notNull().default(false),
    /** 인슐린은 필수(단위) */
    defaultDose: integer('default_dose'),
    active: boolean('active').notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('medications_user_idx').on(t.userId)],
);

export const medicationLogs = pgTable(
  'medication_logs',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    userId: userId(),
    medicationId: bigint('medication_id', { mode: 'number' })
      .notNull()
      .references(() => medications.id),
    slot: medicationSlot('slot').notNull(),
    takenAt: tz('taken_at').notNull(),
    dose: integer('dose'),
    recordDate: date('record_date', { mode: 'string' }).notNull(),
    memo: text('memo'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: tz('deleted_at'),
  },
  (t) => [
    index('medication_logs_user_date_idx').on(t.userId, t.recordDate),
    // 약 하나는 하루 구분별 1번
    uniqueIndex('medication_logs_one_per_slot_uq')
      .on(t.userId, t.medicationId, t.recordDate, t.slot)
      .where(sql`${t.deletedAt} is null`),
  ],
);

export const memos = pgTable(
  'memos',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    userId: userId(),
    content: text('content').notNull(),
    tags: text('tags')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    writtenAt: tz('written_at').notNull(),
    recordDate: date('record_date', { mode: 'string' }).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: tz('deleted_at'),
  },
  (t) => [index('memos_user_date_idx').on(t.userId, t.recordDate)],
);

// ---------- 설정 ----------
export const settings = pgTable('settings', {
  userId: bigint('user_id', { mode: 'number' })
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  targetFasting: smallint('target_fasting').notNull().default(DEFAULT_TARGETS.fasting),
  targetPost: smallint('target_post').notNull().default(DEFAULT_TARGETS.post),
  tolerance: smallint('tolerance').notNull().default(DEFAULT_TARGETS.tolerance),
  hypoThreshold: smallint('hypo_threshold').notNull().default(DEFAULT_TARGETS.hypo),
  alarmFastingAt: time('alarm_fasting_at').notNull().default('09:30'),
  alarmFastingOn: boolean('alarm_fasting_on').notNull().default(true),
  alarmLunchMenuAt: time('alarm_lunch_menu_at').notNull().default('11:30'),
  alarmLunchMenuOn: boolean('alarm_lunch_menu_on').notNull().default(true),
  alarmLunchPostAt: time('alarm_lunch_post_at').notNull().default('13:30'),
  alarmLunchPostOn: boolean('alarm_lunch_post_on').notNull().default(true),
  /** 저녁 식후는 식사 시각 + 2시간 고정 */
  alarmDinnerPostOn: boolean('alarm_dinner_post_on').notNull().default(true),
  alarmDinnerMedAt: time('alarm_dinner_med_at').notNull().default('21:00'),
  alarmDinnerMedOn: boolean('alarm_dinner_med_on').notNull().default(true),
  updatedAt: updatedAt(),
});

export const visits = pgTable(
  'visits',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    userId: userId(),
    visitDate: date('visit_date', { mode: 'string' }).notNull(),
    memo: text('memo'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex('visits_user_date_uq').on(t.userId, t.visitDate)],
);

// ---------- 알림 ----------
export const pushSubscriptions = pgTable(
  'push_subscriptions',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    userId: userId(),
    endpoint: text('endpoint').notNull().unique(),
    p256dh: text('p256dh').notNull(),
    auth: text('auth').notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('push_subscriptions_user_idx').on(t.userId)],
);

export const scheduledNotifications = pgTable(
  'scheduled_notifications',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    userId: userId(),
    kind: notificationKind('kind').notNull(),
    /** 사용자 시간대 기준 날짜 — 하루 한 종류 한 번 */
    localDate: date('local_date', { mode: 'string' }).notNull(),
    sendAt: tz('send_at').notNull(),
    /** 저녁 식후 알림이면 meals.id */
    refId: bigint('ref_id', { mode: 'number' }),
    status: notificationStatus('status').notNull().default('PENDING'),
    sentAt: tz('sent_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('scheduled_notifications_daily_uq').on(t.userId, t.kind, t.localDate),
    index('scheduled_notifications_due_idx')
      .on(t.sendAt)
      .where(sql`${t.status} = 'PENDING'`),
  ],
);
