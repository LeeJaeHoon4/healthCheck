#!/usr/bin/env bash
# 서버 보안·운영 기본 설정 (한 번만, sudo로 실행):  sudo ./harden.sh
#
#  - SSH: 비밀번호 로그인·root 로그인 끄기 (키 로그인만)
#  - fail2ban: SSH 무차별 대입 차단
#  - 자동 보안 업데이트(unattended-upgrades), 재부팅은 하지 않음
#  - journald 로그 최대 200MB
#  - rclone 설치 (서버 밖 백업용)
#  - 매일 03:10(한국 시각) 백업 타이머 (~/app/backup.sh, 놓치면 켜질 때 바로 실행)
#
# 실행 전에 지금 SSH 창을 닫지 마세요. 끝나면 새 창으로 접속되는지 확인한 뒤 닫으세요.
set -euo pipefail

if [ "$(id -u)" -ne 0 ]; then
  echo "sudo ./harden.sh 로 실행해 주세요" >&2
  exit 1
fi

echo "== 패키지 설치"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq fail2ban unattended-upgrades rclone >/dev/null

echo "== SSH: 키 로그인만"
cat > /etc/ssh/sshd_config.d/90-healthcheck.conf <<'EOF'
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin no
MaxAuthTries 4
EOF
sshd -t
systemctl reload ssh || systemctl reload sshd

echo "== fail2ban: SSH 10분에 5번 틀리면 1시간 차단"
cat > /etc/fail2ban/jail.d/healthcheck.local <<'EOF'
[sshd]
enabled = true
maxretry = 5
findtime = 10m
bantime = 1h
EOF
systemctl enable --now fail2ban >/dev/null
systemctl restart fail2ban

echo "== 자동 보안 업데이트"
cat > /etc/apt/apt.conf.d/20auto-upgrades <<'EOF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
APT::Periodic::AutocleanInterval "7";
EOF
systemctl enable --now unattended-upgrades >/dev/null

echo "== journald 로그 크기 제한"
mkdir -p /etc/systemd/journald.conf.d
cat > /etc/systemd/journald.conf.d/size.conf <<'EOF'
[Journal]
SystemMaxUse=200M
EOF
systemctl restart systemd-journald

echo "== 매일 백업 타이머 (03:10 Asia/Seoul)"
APP_USER="${SUDO_USER:-ubuntu}"
APP_DIR="$(getent passwd "$APP_USER" | cut -d: -f6)/app"
cat > /etc/systemd/system/hc-backup.service <<EOF
[Unit]
Description=healthCheck DB 백업
After=docker.service

[Service]
Type=oneshot
User=$APP_USER
WorkingDirectory=$APP_DIR
ExecStart=$APP_DIR/backup.sh
EOF
cat > /etc/systemd/system/hc-backup.timer <<'EOF'
[Unit]
Description=healthCheck DB 백업 (매일)

[Timer]
OnCalendar=*-*-* 03:10:00 Asia/Seoul
Persistent=true
RandomizedDelaySec=5m

[Install]
WantedBy=timers.target
EOF
systemctl daemon-reload
systemctl enable --now hc-backup.timer >/dev/null

echo
echo "완료. 확인:"
echo "  sudo fail2ban-client status sshd"
echo "  systemctl list-timers hc-backup.timer"
echo "  새 터미널에서 ssh 접속이 되는지 확인한 뒤 이 창을 닫으세요."
