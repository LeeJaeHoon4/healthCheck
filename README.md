# 혈당·식단 기록 (healthCheck)

병원 진료 때 보여 줄 혈당·식사·약 기록을 남기는 개인용 PWA입니다.
React PWA + Node.js(Fastify) API + PostgreSQL을 오라클 클라우드 무료 서버 한 대에 Docker Compose로 올립니다.

## 문서

| 문서                                                                                                       | 내용                                                |
| ---------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| [상세 기능 정의서](https://claude.ai/artifact/A91EVB2crse3L1zNKH6Tkf)                                      | 화면별 필드·동작·검증, 알림 규칙, 데이터 모델       |
| [화면정의서](https://claude.ai/artifact/JHZH9AnLKGSpPhh2iZTfnL)                                            | 화면 16개의 요소 번호와 설명                        |
| [운영(배포·백업·복구·감시)](deploy/README.md)                                                              | 서버 설정, 백업 암호, 서버 밖 백업, 복구, 주간 점검 |
| [개발·인프라 계획](https://claude.ai/artifact/1JK9J4116t7kn1omBgMiop)                                      | 기술 선택, 시스템 구성, 개발 단계(M0~M8), 배포·백업 |
| [DB 구조·ERD](docs/db.md)                                                                                  | 테이블 11개, 관계, 제약, enum, 스키마 바꾸는 법     |
| [Figma](https://www.figma.com/design/vkeIOVcTqHyMXExxzcuxmx/Untitled?node-id=0-1&p=f&t=4hpBaWLXzk0AW1ZO-0) | 'MVP 화면 v2'와 '신규 화면' 프레임                  |

## 구조

```
apps/web         React + Vite PWA
apps/api         Fastify API, Drizzle 스키마·마이그레이션
packages/shared  화면과 API가 함께 쓰는 상수·규칙(판정 등)
deploy/          Docker Compose (개발용 DB, 이후 운영 구성)
```

## 시작하기

필요한 것: Node.js 22 이상, pnpm 10, Docker

```bash
pnpm install
pnpm db:up                              # 로컬 PostgreSQL
cp apps/api/.env.example apps/api/.env
pnpm --filter @hc/api db:migrate        # 테이블 11개 생성
pnpm dev                                # 웹 http://localhost:5173, API http://localhost:3000
```

웹 화면에 '서버 상태: 정상'이 보이면 M0 완료 기준을 만족합니다.

## 자주 쓰는 명령

| 명령                                | 하는 일                                |
| ----------------------------------- | -------------------------------------- |
| `pnpm test`                         | 규칙·API 테스트                        |
| `pnpm typecheck`                    | 타입 검사                              |
| `pnpm lint` / `pnpm format`         | 린트 / 포맷                            |
| `pnpm build`                        | 웹·API 빌드                            |
| `pnpm --filter @hc/api db:generate` | 스키마를 바꾼 뒤 마이그레이션 SQL 생성 |

## 진행 상황

- [x] M0 준비: 모노레포, DB 스키마 11개 테이블, 로컬 DB, CI
- [x] M1 인증과 배포 뼈대: 로그인·세션, create-user, Docker Compose 배포(ljh-health.duckdns.org)
- [x] M2 기록 입력: 혈당·식사·약·메모 입력·수정·삭제·되돌리기, 09:30 흐름, 약 목록
- [x] M3 홈과 기록 목록: /api/today·/api/records, 다음 할 일·N / 8·놓침, 기록 목록(7일씩)
- [x] M4 설정·약·진료일: 목표값·알림 설정, 진료일, 비밀번호·시간대, 관리자 사용자 관리
- [x] M5 리포트: 지표·기간 추이·시점별 분포·일지·복용률, 기간 선택, 인쇄
- [x] M6 알림과 PWA: 웹 푸시·스케줄러(알림 5개), 첫 실행 안내, 설치 팝업
- [x] M7 운영 준비: 암호화 백업·복구 리허설, 서버 밖 백업, /healthz 스케줄러 감시, CSP, 서버 보안 스크립트
