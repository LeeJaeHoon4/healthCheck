# 배포

`main`에 푸시하면 GitHub Actions가 검사 → 이미지 빌드 → 서버로 전송 → `deploy.sh` 실행까지 한다.
서버에서는 이미지를 빌드하지 않는다(1 GB 서버라 빌드할 여유가 없음).

| 항목      | 값                                                                   |
| --------- | -------------------------------------------------------------------- |
| 서버      | OCI Always Free VM.Standard.E2.1.Micro (x86, 1 GB + 스왑 2 GB), 도쿄 |
| OS        | Ubuntu 24.04, Docker                                                 |
| 도메인    | ljh-health.duckdns.org → 168.110.3.149                               |
| 컨테이너  | web(Caddy + 정적 파일), api(Fastify), db(PostgreSQL 16)              |
| 서버 폴더 | `~/app` (compose.yml, deploy.sh, .env)                               |

## 서버 처음 설정 (한 번만)

서버에 SSH로 접속해서 실행한다.

```bash
# 1. 앱 폴더와 비밀 값(.env). 비밀번호·비밀값은 무작위로 만든다
mkdir -p ~/app && cd ~/app
cat > .env <<EOF
DOMAIN=ljh-health.duckdns.org
POSTGRES_PASSWORD=$(openssl rand -hex 24)
SESSION_SECRET=$(openssl rand -hex 32)
EOF
chmod 600 .env

# 2. GitHub Actions 배포 전용 SSH 키
ssh-keygen -t ed25519 -f ~/.ssh/github-deploy -N "" -C "github-actions-deploy"
cat ~/.ssh/github-deploy.pub >> ~/.ssh/authorized_keys
cat ~/.ssh/github-deploy      # 이 내용 전체를 GitHub Secret DEPLOY_SSH_KEY에 붙여 넣는다
rm ~/.ssh/github-deploy       # 붙여 넣은 뒤 서버에서는 지운다
```

`.env`는 백업해 둔다. 특히 `POSTGRES_PASSWORD`를 잃어버리면 DB 볼륨을 다시 만들어야 한다.

## GitHub Secrets

저장소 **Settings → Secrets and variables → Actions → New repository secret**

| 이름             | 값                                                             |
| ---------------- | -------------------------------------------------------------- |
| `DEPLOY_HOST`    | `ljh-health.duckdns.org`                                       |
| `DEPLOY_USER`    | `ubuntu`                                                       |
| `DEPLOY_SSH_KEY` | 위 2번에서 출력한 개인 키 전체(`-----BEGIN` ~ `END-----` 포함) |

## 첫 배포 후 계정 만들기

```bash
cd ~/app
docker compose exec api node dist/cli/create-user.js --login-id <아이디> --admin
```

## 알림 키 만들기 (한 번만)

푸시 알림에는 VAPID 키 한 쌍이 필요하다. 서버 `~/app`에서:

```bash
cd ~/app
docker compose run --rm --no-deps api node dist/cli/vapid-keys.js >> .env
docker compose up -d api
```

- `.env`에 `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` 두 줄이 붙는다. **키를 바꾸면 모든 기기의 알림 구독이 끊기므로** `.env`를 백업해 둔다.
- 키가 없으면 앱은 그대로 돌고 알림만 오지 않는다(`docker compose logs api`에 경고).
- 확인: 앱 설정 → 알림 → '알림 시험 보내기'.

## 자주 쓰는 명령 (서버 ~/app)

| 명령                          | 하는 일                                       |
| ----------------------------- | --------------------------------------------- |
| `docker compose ps`           | 컨테이너 상태                                 |
| `docker compose logs -f api`  | API 로그                                      |
| `docker compose logs web`     | Caddy 로그(인증서 발급 확인)                  |
| `./deploy.sh <이전 커밋 SHA>` | 이전 버전으로 되돌리기(이미지가 남아 있을 때) |
| `free -h`                     | 메모리·스왑 확인                              |
