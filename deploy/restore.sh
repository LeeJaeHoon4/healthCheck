#!/usr/bin/env bash
# 백업 복구 (서버 ~/app에서 실행)
#
#   ./restore.sh check [파일]   리허설: 임시 DB 컨테이너에 복원해 테이블별 행 수를 보여 주고 지운다.
#                                운영 DB는 건드리지 않는다. 파일을 빼면 가장 최근 백업
#   ./restore.sh apply <파일>   실제 복구: 지금 DB를 백업 시점으로 되돌린다 (확인 질문 있음)
#
# 다른 서버로 옮길 때: env-<시각>.enc를 먼저 풀어 .env를 만들고(아래 decrypt-env), compose를 띄운 뒤 apply
#   ./restore.sh decrypt-env <env-파일>  → .env.restored 로 풀어 준다
set -euo pipefail
cd "$(dirname "$0")"

env_get() { grep -E "^$1=" .env 2>/dev/null | tail -1 | cut -d= -f2- || true; }
BACKUP_PASSPHRASE="${BACKUP_PASSPHRASE:-$(env_get BACKUP_PASSPHRASE)}"
if [ -z "$BACKUP_PASSPHRASE" ]; then
  read -rsp "백업 암호(BACKUP_PASSPHRASE): " BACKUP_PASSPHRASE
  echo
fi
export BACKUP_PASSPHRASE
DEC=(openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass env:BACKUP_PASSPHRASE)
DIR="${BACKUP_DIR:-$PWD/backups}"

latest() { ls -1t "$DIR"/hc-*.dump.enc 2>/dev/null | head -1; }

cmd="${1:-}"
file="${2:-}"

case "$cmd" in
  check)
    file="${file:-$(latest)}"
    [ -f "$file" ] || { echo "백업 파일이 없습니다: $file" >&2; exit 1; }
    name="hc-restore-check-$$"
    trap 'docker rm -f "$name" >/dev/null 2>&1 || true' EXIT
    echo "리허설: $(basename "$file") → 임시 컨테이너 $name"
    docker run -d --name "$name" --memory 200m -e POSTGRES_PASSWORD=check -e POSTGRES_DB=hc \
      postgres:16-alpine -c shared_buffers=16MB >/dev/null
    for _ in $(seq 1 30); do
      docker exec "$name" pg_isready -U postgres -d hc >/dev/null 2>&1 && break
      sleep 1
    done
    "${DEC[@]}" -in "$file" | docker exec -i "$name" pg_restore -U postgres -d hc --no-owner --exit-on-error
    echo "복원된 테이블과 행 수:"
    docker exec "$name" psql -U postgres -d hc -At -F $'\t' -c "
      select relname, n_live_tup from pg_stat_user_tables order by relname;" | column -t
    docker exec "$name" psql -U postgres -d hc -At -c "analyze;" >/dev/null
    docker exec "$name" psql -U postgres -d hc -At -F $'\t' -c "
      select 'users', count(*) from users union all
      select 'glucose_readings', count(*) from glucose_readings union all
      select 'meals', count(*) from meals union all
      select 'medication_logs', count(*) from medication_logs;" | column -t
    echo "리허설 성공. 임시 컨테이너를 지웁니다."
    ;;

  apply)
    [ -f "$file" ] || { echo "사용법: ./restore.sh apply <백업 파일>" >&2; exit 1; }
    echo "지금 DB를 $(basename "$file") 시점으로 되돌립니다. 그 뒤에 쌓인 기록은 사라집니다."
    read -rp "계속하려면 'restore'를 입력하세요: " ok
    [ "$ok" = "restore" ] || { echo "취소했습니다"; exit 1; }
    # 되돌리기 전에 지금 상태를 한 번 더 백업
    ./backup.sh || echo "지금 상태 백업에 실패했지만 계속합니다" >&2
    docker compose stop api
    docker compose exec -T db psql -U hc -d hc -v ON_ERROR_STOP=1 -c \
      "drop schema if exists drizzle cascade; drop schema public cascade; create schema public;"
    "${DEC[@]}" -in "$file" | docker compose exec -T db pg_restore -U hc -d hc --no-owner --exit-on-error
    docker compose start api
    echo "복구 완료. 앱에서 기록을 확인해 주세요."
    ;;

  decrypt-env)
    [ -f "$file" ] || { echo "사용법: ./restore.sh decrypt-env <env-파일>" >&2; exit 1; }
    umask 077
    "${DEC[@]}" -in "$file" -out .env.restored
    echo ".env.restored 를 만들었습니다. 내용을 확인한 뒤 .env로 바꿔 주세요."
    ;;

  *)
    sed -n '2,10p' "$0"
    exit 1
    ;;
esac
