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

## 체험 계정 (선택)

남에게 보여 줄 때 쓰는 계정. 2주치 예시 기록이 들어 있고, 방문자가 입력·수정해 봐도 **매일 04시(서울)에 처음 상태로 돌아간다**.
비밀번호·시간대 변경과 알림 받기는 막혀 있고, 일반 사용자 권한이라 다른 사람의 기록은 볼 수 없다.

```bash
cd ~/app
echo "DEMO_LOGIN_ID=demo" >> .env
echo "DEMO_PASSWORD=$(openssl rand -hex 8)" >> .env
docker compose up -d api        # 켜지면서 체험 계정을 만든다
```

- 로그인 화면에 **'체험 계정으로 둘러보기'** 버튼이 생긴다(누르면 바로 들어감).
- 지금 바로 초기화: `docker compose exec api node dist/cli/demo-reset.js`
- 끄기: `.env`에서 두 줄을 지우고 `docker compose up -d api` → 버튼이 사라진다. 계정은 설정 → 사용자 관리에서 끈다.

## 운영 준비 (M7, 한 번만)

### 1. 보안 기본 설정과 백업 타이머

```bash
cd ~/app
sudo ./harden.sh
```

SSH 비밀번호·root 로그인 끄기, fail2ban, 자동 보안 업데이트, 로그 크기 제한, rclone 설치, **매일 03:10 백업 타이머**를 한 번에 한다.
끝나면 **지금 창을 닫지 말고 새 터미널로 SSH 접속이 되는지 먼저 확인**한다.

### 2. 백업 암호

백업 파일은 암호화해서 저장한다. 암호를 `.env`에 넣고, **같은 암호를 비밀번호 관리자 등 서버 밖에도 보관**한다(서버가 사라지면 이 암호 없이는 백업을 풀 수 없다).

```bash
cd ~/app
echo "BACKUP_PASSPHRASE=$(openssl rand -base64 24)" >> .env
grep BACKUP_PASSPHRASE .env      # 이 값을 서버 밖에 적어 둔다
./backup.sh                      # 한 번 바로 실행해 확인
./restore.sh check               # 복구 리허설: 임시 DB에 풀어 보고 지운다(운영 DB는 그대로)
```

- 백업은 `~/app/backups/`에 14일치(`hc-<시각>.dump.enc`, `env-<시각>.enc`).
- 타이머 확인: `systemctl list-timers hc-backup.timer`, 결과: `journalctl -u hc-backup -n 20`.

### 3. 서버 밖 백업 (OCI Object Storage, 권장)

서버가 회수·고장 나도 기록이 남도록 매일 백업을 오브젝트 스토리지에도 올린다(Always Free 20 GB 안).

1. OCI 콘솔 → **Storage → Buckets → Create Bucket**: 이름 `healthcheck-backup`, 기본값(Private).
2. 콘솔 오른쪽 위 프로필 → **My profile → Customer secret keys → Generate secret key**. 나오는 Secret(한 번만 보임)과 Access key를 적어 둔다.
3. 네임스페이스 확인: **Buckets 화면의 Namespace** 값.
4. 서버에서 rclone 설정 (값은 직접 넣는다):

```bash
rclone config create oci s3 provider=Other \
  access_key_id=<Access key> secret_access_key=<Secret> \
  endpoint=https://<Namespace>.compat.objectstorage.ap-tokyo-1.oraclecloud.com \
  region=ap-tokyo-1 acl=private
echo "BACKUP_REMOTE=oci:healthcheck-backup" >> ~/app/.env
cd ~/app && ./backup.sh && rclone ls oci:healthcheck-backup
```

서버 밖 백업은 30일치 남긴다(`BACKUP_REMOTE_KEEP_DAYS`).

### 4. 가동 감시 (UptimeRobot 무료)

1. uptimerobot.com 가입 → **New monitor** → Type **HTTP(s) - Keyword**.
2. URL `https://ljh-health.duckdns.org/healthz`, Keyword `"status":"ok"`(있어야 정상), 간격 5분.
3. 알림 받을 메일을 넣는다.

`/healthz`는 DB가 끊기거나 **알림 스케줄러가 5분 넘게 멈추면 503**을 준다(`{"status","db","notifier"}`).

## 복구

| 상황                     | 할 일                                                                                                                                                             |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 잘못 지운 기록을 되살림  | `./restore.sh apply backups/hc-<시각>.dump.enc` (그 시점 이후 기록은 사라짐. 실행 전 자동으로 지금 상태를 백업)                                                   |
| 서버가 사라짐(새 서버로) | 새 서버 준비 → `rclone copy oci:healthcheck-backup ./restore-files` → `./restore.sh decrypt-env <env 파일>`로 .env 복원 → 배포 → `./restore.sh apply <dump 파일>` |
| 분기마다 리허설          | `./restore.sh check` 결과의 행 수가 앱 화면과 맞는지 본다                                                                                                         |

## 정기 점검 (주 1회, 5분)

- [ ] `journalctl -u hc-backup -n 5`에 '백업 완료'가 매일 있는지
- [ ] `docker compose logs --since 168h api | grep -E "푸시 발송 실패|ERROR"`
- [ ] `free -h`, `df -h /` (디스크 80% 아래)
- [ ] OCI 콘솔 → Instance → Metrics: CPU·네트워크가 7일 내내 매우 낮으면 유휴 회수 대상이 될 수 있다. 회수돼도 서버 밖 백업으로 새 서버에 복구한다

## 자주 쓰는 명령 (서버 ~/app)

| 명령                               | 하는 일                                       |
| ---------------------------------- | --------------------------------------------- |
| `docker compose ps`                | 컨테이너 상태                                 |
| `docker compose logs -f api`       | API 로그                                      |
| `docker compose logs web`          | Caddy 로그(인증서 발급 확인)                  |
| `./deploy.sh <이전 커밋 SHA>`      | 이전 버전으로 되돌리기(이미지가 남아 있을 때) |
| `free -h`                          | 메모리·스왑 확인                              |
| `./backup.sh`                      | 지금 바로 백업                                |
| `./restore.sh check`               | 가장 최근 백업으로 복구 리허설                |
| `sudo fail2ban-client status sshd` | 차단된 IP                                     |
