#!/usr/bin/env bash
set -euo pipefail
# 跑者专用。临时信任根只放在本次 Android 联调构建的 debug 资源目录。
work=$(mktemp -d)
export CVU_DATA_DIR="$work/data" CVU_PUBLIC_URL=https://127.0.0.1:18443 TRUSTED_PROXIES=127.0.0.1
export CVU_ADMIN_EMAIL=offline@example.invalid CVU_ADMIN_PASSWORD
CVU_ADMIN_PASSWORD=$(openssl rand -hex 24)
nginx_name="cvu-android-$$"
"$RUNNER_TEMP/cvu" &
controller=$!
cleanup() {
  kill "$controller" || true
  docker stop -t 2 "$nginx_name" >/dev/null || true
}
trap cleanup EXIT
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -keyout "$work/privkey.pem" -out "$work/fullchain.pem" \
  -subj '/CN=127.0.0.1' -addext 'subjectAltName=IP:127.0.0.1' 2>/dev/null
sed -e 's/panel.example.org/127.0.0.1/g' -e 's/listen 80;/listen 18080;/' -e 's/listen 443 ssl;/listen 18443 ssl;/' \
  deploy/nginx/chenvpsunion.conf.example > "$work/default.conf"
docker run -d --rm --name "$nginx_name" --network host \
  -v "$work/fullchain.pem:/etc/letsencrypt/live/127.0.0.1/fullchain.pem:ro" \
  -v "$work/privkey.pem:/etc/letsencrypt/live/127.0.0.1/privkey.pem:ro" \
  -v "$work/default.conf:/etc/nginx/conf.d/default.conf:ro" nginx:stable-alpine
curl -fsS --retry 10 --retry-connrefused --cacert "$work/fullchain.pem" "$CVU_PUBLIC_URL/healthz"
post() {
  curl -fsS --cacert "$work/fullchain.pem" -b "$work/session" -c "$work/session" \
    -H 'Content-Type: application/json' -d "$2" "$CVU_PUBLIC_URL/api/v1/$1"
}
post auth/login "$(jq -n '{email:env.CVU_ADMIN_EMAIL,password:env.CVU_ADMIN_PASSWORD}')" > /dev/null
host=$(post servers '{"name":"离线主机","ip":"offline.example.invalid","mode":"agent"}' | jq -er .server.id)
post notes "$(jq -n --arg host "$host" '{serverId:$host,title:"离线启动回归备注",content:"仅在设备本地解密的只读内容"}')" > /dev/null
res=android/app/src/debug/res
mkdir -p "$res/xml" "$res/raw"
cp "$work/fullchain.pem" "$res/raw/test_ca.pem"
sed 's/src="system"/src="@raw\/test_ca"/' android/app/src/main/res/xml/network_security_config.xml > "$res/xml/network_security_config.xml"
(cd android && ./gradlew :app:assembleDebug :app:assembleDebugAndroidTest --quiet)
export CVU_TEST_SESSION_DIR="$work"
CVU_TEST_PASSWORD="$CVU_ADMIN_PASSWORD" bash scripts/android-offline.sh
