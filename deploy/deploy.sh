#!/usr/bin/env bash
# 서버에서 실행: ./deploy.sh <이미지 태그>
# 새 이미지로 띄우고 /healthz를 확인한다. 실패하면 직전 버전으로 되돌린다.
set -euo pipefail
cd "$(dirname "$0")"

NEW_TAG="${1:?이미지 태그가 필요합니다}"
PREV_TAG="$(grep -E '^IMAGE_TAG=' .env | cut -d= -f2- || true)"
DOMAIN="$(grep -E '^DOMAIN=' .env | cut -d= -f2-)"

set_tag() {
  if grep -qE '^IMAGE_TAG=' .env; then
    sed -i "s/^IMAGE_TAG=.*/IMAGE_TAG=$1/" .env
  else
    echo "IMAGE_TAG=$1" >> .env
  fi
}

set_tag "$NEW_TAG"
docker compose up -d --remove-orphans

# 처음 배포 때는 인증서 발급 때문에 1~2분 걸릴 수 있다
for _ in $(seq 1 36); do
  if curl -fsS --max-time 5 --resolve "$DOMAIN:443:127.0.0.1" "https://$DOMAIN/healthz" >/dev/null 2>&1; then
    echo "배포 성공: $NEW_TAG"
    # 지금 버전과 직전 버전 이미지만 남긴다
    docker images --format '{{.Repository}}:{{.Tag}}' \
      | grep -E '^hc-(api|web):' \
      | grep -vE ":(${NEW_TAG}|${PREV_TAG:-none})$" \
      | xargs -r docker rmi >/dev/null 2>&1 || true
    exit 0
  fi
  sleep 5
done

echo "헬스체크 실패: $NEW_TAG" >&2
docker compose ps >&2 || true
docker compose logs --tail 50 >&2 || true
if [ -n "${PREV_TAG:-}" ]; then
  echo "직전 버전으로 되돌립니다: $PREV_TAG" >&2
  set_tag "$PREV_TAG"
  docker compose up -d
fi
exit 1
