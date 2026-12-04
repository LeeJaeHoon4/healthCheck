#!/usr/bin/env bash
# 매일 DB 백업 (서버 ~/app에서 cron으로 실행. deploy/README.md '백업' 참고)
#
#  1) pg_dump(custom 형식) → AES-256으로 암호화 → backups/hc-<시각>.dump.enc
#  2) 복원할 수 있는 파일인지 목록을 읽어 확인
#  3) .env(DB 비밀번호·알림 키)도 암호화해 함께 보관
#  4) 로컬은 BACKUP_KEEP_DAYS(기본 14)일, 서버 밖(BACKUP_REMOTE)은 BACKUP_REMOTE_KEEP_DAYS(기본 30)일 보관
#
# 필요한 .env 값: BACKUP_PASSPHRASE (잃어버리면 백업을 풀 수 없다. 비밀번호 관리자에 따로 보관)
# 선택: BACKUP_REMOTE=oci:healthcheck-backup  (rclone 원격 이름:버킷)
set -euo pipefail
cd "$(dirname "$0")"

env_get() { grep -E "^$1=" .env 2>/dev/null | tail -1 | cut -d= -f2- || true; }

BACKUP_PASSPHRASE="${BACKUP_PASSPHRASE:-$(env_get BACKUP_PASSPHRASE)}"
BACKUP_REMOTE="${BACKUP_REMOTE:-$(env_get BACKUP_REMOTE)}"
KEEP_DAYS="${BACKUP_KEEP_DAYS:-$(env_get BACKUP_KEEP_DAYS)}"
KEEP_DAYS="${KEEP_DAYS:-14}"
REMOTE_KEEP_DAYS="${BACKUP_REMOTE_KEEP_DAYS:-$(env_get BACKUP_REMOTE_KEEP_DAYS)}"
REMOTE_KEEP_DAYS="${REMOTE_KEEP_DAYS:-30}"
DIR="${BACKUP_DIR:-$PWD/backups}"
# 시험할 때 바꿀 수 있게 명령을 변수로 둔다
DUMP_CMD="${DUMP_CMD:-docker compose exec -T db pg_dump -U hc -d hc --format=custom --no-owner}"
LIST_CMD="${LIST_CMD:-docker compose exec -T db pg_restore --list}"

if [ -z "$BACKUP_PASSPHRASE" ]; then
  echo "BACKUP_PASSPHRASE가 .env에 없습니다" >&2
  exit 1
fi
export BACKUP_PASSPHRASE

umask 077
mkdir -p "$DIR"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT="$DIR/hc-$STAMP.dump.enc"
ENC=(openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt -pass env:BACKUP_PASSPHRASE)
DEC=(openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass env:BACKUP_PASSPHRASE)

log() { echo "$(date '+%F %T') $*"; }

log "백업 시작"
$DUMP_CMD | "${ENC[@]}" -out "$OUT.tmp"
mv "$OUT.tmp" "$OUT"

# 풀어서 복원 목록을 읽을 수 있어야 성공
TABLES="$("${DEC[@]}" -in "$OUT" | $LIST_CMD | grep -c ' TABLE DATA ' || true)"
if [ "${TABLES:-0}" -lt 1 ]; then
  log "백업 확인 실패: 테이블 데이터가 없습니다 ($OUT)" >&2
  exit 1
fi
log "백업 완료: $(basename "$OUT") ($(du -h "$OUT" | cut -f1), 테이블 $TABLES개)"

# .env도 함께 (DB 비밀번호·알림 키가 없으면 복구가 반쪽이 된다)
if [ -f .env ]; then
  "${ENC[@]}" -in .env -out "$DIR/env-$STAMP.enc"
fi

# 오래된 로컬 백업 지우기
find "$DIR" -maxdepth 1 -type f \( -name 'hc-*.dump.enc' -o -name 'env-*.enc' \) -mtime +"$KEEP_DAYS" -delete

# 서버 밖으로 (rclone 설정이 있을 때만)
if [ -n "$BACKUP_REMOTE" ]; then
  if command -v rclone >/dev/null 2>&1; then
    rclone copy "$OUT" "$BACKUP_REMOTE/db/" --quiet
    [ -f "$DIR/env-$STAMP.enc" ] && rclone copy "$DIR/env-$STAMP.enc" "$BACKUP_REMOTE/env/" --quiet
    rclone delete "$BACKUP_REMOTE" --min-age "${REMOTE_KEEP_DAYS}d" --quiet || true
    log "서버 밖 보관 완료: $BACKUP_REMOTE"
  else
    log "rclone이 없어 서버 밖 보관을 건너뜁니다" >&2
  fi
fi

date -u +%FT%TZ > "$DIR/last-success"
