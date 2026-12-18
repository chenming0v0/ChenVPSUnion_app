#!/bin/sh
set -eu
umask 077
if [ "$(id -u)" -ne 0 ] || [ "$#" -ne 3 ]; then
  echo '用法：sudo sh cvu-install.sh https://panel.example.org 主机ID 一次性令牌' >&2
  exit 2
fi
base=${1%/}
id=$2
token=$3
case "$base" in https://*) ;; *) echo '控制端需要 HTTPS' >&2; exit 2 ;; esac
case "${base#https://}" in ''|*[!a-zA-Z0-9.:_\[\]-]*) echo '站点地址无效' >&2; exit 2 ;; esac
case "$id" in ''|*[!a-zA-Z0-9_-]*) echo '主机 ID 无效' >&2; exit 2 ;; esac
case "$(uname -m)" in
  x86_64|amd64) arch=amd64 ;;
  aarch64|arm64) arch=arm64 ;;
  *) echo '支持 Linux amd64 / arm64' >&2; exit 2 ;;
esac
for program in curl sha256sum install systemctl; do
  command -v "$program" >/dev/null || { echo "请先安装 $program" >&2; exit 1; }
done
file=cvu-agent-linux-$arch
stage=$(mktemp -d)
trap 'unlink "$stage/$file" 2>/dev/null || true; unlink "$stage/SHA256SUMS" 2>/dev/null || true; rmdir "$stage" 2>/dev/null || true' EXIT
curl --proto '=https' -fsS "$base/install/$file" -o "$stage/$file"
curl --proto '=https' -fsS "$base/install/SHA256SUMS" -o "$stage/SHA256SUMS"
(cd "$stage" && awk -v f="$file" '$2==f' SHA256SUMS | sha256sum -c -)
chmod 700 "$stage/$file"
install -d -m 700 /var/lib/cvu-agent
CVU_ENROLL_TOKEN="$token" "$stage/$file" -server "$base" -id "$id" -enroll
install -m 755 "$stage/$file" /usr/local/bin/cvu-agent
cat > /etc/systemd/system/cvu-agent.service <<UNIT
[Unit]
Description=ChenVPSUnion Agent
Wants=network-online.target
After=network-online.target
[Service]
ExecStart=/usr/local/bin/cvu-agent -server $base -id $id
Restart=always
RestartSec=5
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=read-only
PrivateTmp=true
RestrictSUIDSGID=true
[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable cvu-agent.service
systemctl restart cvu-agent.service
systemctl is-active cvu-agent.service
