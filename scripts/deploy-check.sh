#!/usr/bin/env bash
set -euo pipefail
# 仅用临时证书与空白数据卷检查反向代理和安装包。
work=$(mktemp -d)
export CVU_PUBLIC_URL=https://localhost:18443
export CVU_SETUP_TOKEN
CVU_SETUP_TOKEN=$(openssl rand -hex 32)
compose=(docker compose -p "cvu-test-$$" -f deploy/docker-compose.yml)
nginx_name="cvu-nginx-$$"
cleanup() {
  docker stop -t 2 "$nginx_name" >/dev/null 2>&1 || true
  "${compose[@]}" down --volumes
}
trap cleanup EXIT
"${compose[@]}" config --quiet
"${compose[@]}" up --build -d
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -keyout "$work/privkey.pem" -out "$work/fullchain.pem" \
  -subj '/CN=localhost' -addext 'subjectAltName=DNS:localhost' 2>/dev/null
sed -e 's/panel.example.org/localhost/g' -e 's/listen 80;/listen 18080;/' \
    -e 's/listen 443 ssl;/listen 18443 ssl;/' -e 's|https://localhost\$|https://localhost:18443$|' \
    deploy/nginx/chenvpsunion.conf.example > "$work/default.conf"
nginx_opts=(--network host -v "$work:/etc/letsencrypt/live/localhost:ro" -v "$work/default.conf:/etc/nginx/conf.d/default.conf:ro")
docker run --rm "${nginx_opts[@]}" nginx:stable-alpine nginx -t
docker run -d --rm --name "$nginx_name" "${nginx_opts[@]}" nginx:stable-alpine
curl -fsS --retry 10 --retry-connrefused --cacert "$work/fullchain.pem" "$CVU_PUBLIC_URL/healthz"
curl -sSI http://localhost:18080/ | grep -i '301 Moved'
request=(curl -fsS --cacert "$work/fullchain.pem")
"${request[@]}" -I "$CVU_PUBLIC_URL/" > "$work/headers"
grep -qi 'strict-transport-security' "$work/headers"
grep -qi 'content-security-policy' "$work/headers"
"${request[@]}" "$CVU_PUBLIC_URL/api/v1/setup/status" | grep -q '"initialized":false'
"${request[@]}" "$CVU_PUBLIC_URL/" | grep -qi '<script'
for file in cvu-agent-linux-amd64 cvu-agent-linux-arm64 SHA256SUMS install-agent.sh; do
  "${request[@]}" "$CVU_PUBLIC_URL/install/$file" -o "$work/$file"
done
(cd "$work" && sha256sum -c SHA256SUMS && sh -n install-agent.sh)
export NODE_EXTRA_CA_CERTS="$work/fullchain.pem"
export CVU_CHECK_DIR="$work"
node scripts/check-wss.mjs
"${compose[@]}" restart controller
"${request[@]}" --retry 10 --retry-all-errors "$CVU_PUBLIC_URL/api/v1/setup/status" | grep -q '"initialized":true'
