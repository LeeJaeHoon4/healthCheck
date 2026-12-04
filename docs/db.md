# DB 구조

PostgreSQL 16, 테이블 11개. 스키마 원본은 [`apps/api/src/db/schema.ts`](../apps/api/src/db/schema.ts)(Drizzle), 마이그레이션 SQL은 `apps/api/drizzle/`.

## 공통 규칙

- **사용자별 분리**: 사용자 소유 테이블에는 모두 `user_id`가 있고, API는 세션의 사용자 id로만 조회한다(요청 본문의 user_id는 받지 않음). 사용자를 지우면 그 사용자의 행도 함께 지워진다(`on delete cascade`).
- **시각은 UTC**(`timestamptz`)로 저장하고, **`record_date`는 사용자 시간대 기준 날짜**(`date`)다. 화면의 '어느 날 기록인지'는 모두 `record_date`로 묶는다.
  - 식사와 연결된 혈당은 그 식사의 `record_date`를 따른다(자정 넘겨 잰 저녁 식후도 전날 기록).
- **소프트 삭제**: 기록 테이블 4개(`glucose_readings`, `meals`, `medication_logs`, `memos`)는 지우면 `deleted_at`만 채운다. 5초 '되돌리기'가 이 값을 비운다. 조회는 항상 `deleted_at is null`.
- **하루 한 번 기록**은 '삭제되지 않은 행'만 대상으로 하는 부분 유니크 인덱스로 막는다.
- 모든 행에 `created_at`, 고칠 수 있는 행에는 `updated_at`(수정할 때 자동 갱신). 수정 이력은 따로 두지 않는다.

## ERD

```mermaid
erDiagram
    users ||--o{ sessions : "로그인"
    users ||--|| settings : "설정 1행"
    users ||--o{ meals : ""
    users ||--o{ glucose_readings : ""
    users ||--o{ medications : "약 목록"
    users ||--o{ medication_logs : ""
    users ||--o{ memos : ""
    users ||--o{ visits : "진료일"
    users ||--o{ push_subscriptions : "기기"
    users ||--o{ scheduled_notifications : "알림 예약"
    meals |o--o{ glucose_readings : "식후 연결(선택)"
    medications ||--o{ medication_logs : "약 하나에 한 행"
    meals |o..o{ scheduled_notifications : "ref_id: 저녁 식후"

    users {
        bigserial id PK
        text login_id UK
        text password_hash "argon2"
        user_role role "ADMIN | USER"
        text timezone "기본 Asia/Seoul"
        smallint failed_login_count
        timestamptz locked_until "5번 실패 시 10분"
        boolean active "끄면 로그인 불가"
    }
    sessions {
        bigserial id PK
        bigint user_id FK
        text token_hash UK "토큰의 sha256만 저장"
        timestamptz expires_at "30일, 쓰면 연장"
        text user_agent
    }
    settings {
        bigint user_id PK,FK
        smallint target_fasting "80"
        smallint target_post "120"
        smallint tolerance "20"
        smallint hypo_threshold "70"
        time alarm_fasting_at "09:30 + _on"
        time alarm_lunch_menu_at "11:30 + _on"
        time alarm_lunch_post_at "13:30 + _on"
        boolean alarm_dinner_post_on "식사+2시간"
        time alarm_dinner_med_at "21:00 + _on"
    }
    meals {
        bigserial id PK
        bigint user_id FK
        meal_type type "BREAKFAST | LUNCH | DINNER | SNACK"
        timestamptz eaten_at
        text menu
        boolean skipped "저녁 안 먹음"
        date record_date
        timestamptz deleted_at
    }
    glucose_readings {
        bigserial id PK
        bigint user_id FK
        smallint value "mg/dL 1~999"
        glucose_slot slot "FASTING | LUNCH_POST | DINNER_POST | OTHER"
        timestamptz measured_at
        bigint meal_id FK "null 허용"
        date record_date
        text memo
        timestamptz deleted_at
    }
    medications {
        bigserial id PK
        bigint user_id FK
        text name
        medication_kind kind "PILL | INSULIN"
        boolean morning
        boolean evening
        integer default_dose "인슐린 필수"
        boolean active "지우면 false"
    }
    medication_logs {
        bigserial id PK
        bigint user_id FK
        bigint medication_id FK
        medication_slot slot "MORNING | EVENING"
        timestamptz taken_at
        integer dose "인슐린 단위"
        date record_date
        text memo
        timestamptz deleted_at
    }
    memos {
        bigserial id PK
        bigint user_id FK
        text content
        text_array tags
        timestamptz written_at
        date record_date
        timestamptz deleted_at
    }
    visits {
        bigserial id PK
        bigint user_id FK
        date visit_date
        text memo
    }
    push_subscriptions {
        bigserial id PK
        bigint user_id FK
        text endpoint UK "기기마다 한 행"
        text p256dh
        text auth
    }
    scheduled_notifications {
        bigserial id PK
        bigint user_id FK
        notification_kind kind
        date local_date "사용자 시간대 날짜"
        timestamptz send_at
        bigint ref_id "저녁 식후면 meals.id"
        notification_status status "PENDING | SENT | CANCELED | FAILED"
        timestamptz sent_at
    }
```

선의 뜻: `||--o{` 한 명이 여러 개, `||--||` 하나씩, `|o--o{` 없어도 되는 연결. 점선(`..`)은 외래 키 없이 id만 담는 관계.

## 테이블

### 계정

| 테이블     | 하는 일                                       | 주요 제약                                     |
| ---------- | --------------------------------------------- | --------------------------------------------- |
| `users`    | 계정. 공개 가입은 없고 관리자·CLI가 만든다    | `login_id` 유니크                             |
| `sessions` | 로그인 세션. 쿠키 토큰 원문은 저장하지 않는다 | `token_hash` 유니크, `user_id` 인덱스         |
| `settings` | 목표값·알림 시각과 켜기. 사용자당 1행         | `user_id`가 기본 키. 계정을 만들 때 함께 생성 |

### 기록 (소프트 삭제)

| 테이블             | 하는 일                                                       | 주요 제약                                                                                          |
| ------------------ | ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `meals`            | 식사. 저녁 '안 먹음'은 `skipped=true`, `menu=''`              | (user, record_date, type) 유니크 — 간식 제외, 삭제 안 된 행만 (`meals_one_per_day_uq`)             |
| `glucose_readings` | 혈당. 식후는 `meal_id`로 식사와 연결(선택)                    | 같은 날 같은 시점 중복은 API가 확인 후 허용. 식사가 지워지면 연결만 풀린 것으로 보임               |
| `medications`      | 약 목록. 지우면 `active=false`(지난 기록은 남음)              | 인슐린은 `default_dose` 필수(API 검증)                                                             |
| `medication_logs`  | 투여 기록. 약 하나에 한 행, 같은 날·같은 구분을 묶음으로 다룸 | (user, medication, record_date, slot) 유니크 — 삭제 안 된 행만 (`medication_logs_one_per_slot_uq`) |
| `memos`            | 메모와 태그                                                   | —                                                                                                  |

모든 기록 테이블에 (user_id, record_date) 인덱스가 있다(홈·목록·리포트 조회용).

### 진료·알림

| 테이블                    | 하는 일                                                                             | 주요 제약                                                                            |
| ------------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `visits`                  | 진료일. 가장 최근 지난 날짜가 리포트 '지난 진료 이후'의 시작일                      | (user, visit_date) 유니크                                                            |
| `push_subscriptions`      | 웹 푸시 구독. 410 응답이 오면 지운다                                                | `endpoint` 유니크 (같은 기기로 다른 계정 로그인 시 그 계정으로 옮김)                 |
| `scheduled_notifications` | 알림 예약과 결과. 고정 알림은 시각이 되면, 저녁 식후는 저녁 식사를 저장할 때 만든다 | (user, kind, local_date) 유니크 → 하루 한 종류 한 번. PENDING만 부분 인덱스(send_at) |

## enum

| 이름                  | 값                                                                                                               |
| --------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `user_role`           | ADMIN, USER                                                                                                      |
| `glucose_slot`        | FASTING(공복), LUNCH_POST(점심 식후), DINNER_POST(저녁 식후), OTHER(기타)                                        |
| `meal_type`           | BREAKFAST, LUNCH, DINNER, SNACK                                                                                  |
| `medication_kind`     | PILL(먹는 약), INSULIN                                                                                           |
| `medication_slot`     | MORNING, EVENING                                                                                                 |
| `notification_kind`   | FASTING_MORNING(09:30), LUNCH_MENU(11:30), LUNCH_POST(13:30), DINNER_POST(식사+2시간), DINNER_MED_MISSING(21:00) |
| `notification_status` | PENDING, SENT, CANCELED, FAILED                                                                                  |

## 스키마를 바꿀 때

1. `apps/api/src/db/schema.ts` 수정
2. `pnpm --filter @hc/api db:generate` → `apps/api/drizzle/`에 SQL이 생긴다. 내용을 읽어 보고 함께 커밋
3. 이 문서의 ERD·표도 같이 고친다
4. 배포하면 API가 시작할 때 마이그레이션을 먼저 적용한다
