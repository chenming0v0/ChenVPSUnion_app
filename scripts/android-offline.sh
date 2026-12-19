#!/usr/bin/env bash
set -euo pipefail
# 仅在独立、空白的模拟器上安装本次构建，强停由应用进程外的 adb 执行。
pkg=com.chenlin.chenvpsunion
[[ $(adb shell getprop ro.kernel.qemu | tr -d '\r') == 1 ]]
if adb shell pm list packages | tr -d '\r' | grep -Fxq "package:$pkg"; then
  echo '请使用尚未安装应用的测试模拟器' >&2
  exit 1
fi
previous=$(adb shell settings get global airplane_mode_on | tr -d '\r')
cleanup() {
  if [[ $previous == 0 ]]; then adb shell cmd connectivity airplane-mode disable; fi
  if [[ -n ${forwarded:-} ]]; then adb reverse --remove tcp:18443 || true; fi
  adb uninstall "$pkg.test"
  adb uninstall "$pkg"
}
adb install android/app/build/outputs/apk/debug/app-debug.apk
trap cleanup EXIT
adb install android/app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk
run_phase() {
  local result
  echo "Android $1"
  result=$(adb shell am instrument -w -e class "$pkg.OfflineLaunchTest" -e phase "$@" "$pkg.test/androidx.test.runner.AndroidJUnitRunner")
  echo "$result"
  grep -Fq 'OK (1 test)' <<< "$result"
}
if [[ -n ${CVU_TEST_PASSWORD:-} ]]; then
  adb reverse tcp:18443 tcp:18443
  forwarded=1
  run_phase online -e password "$CVU_TEST_PASSWORD"
  adb reverse --remove tcp:18443
  unset forwarded
else
  run_phase seed
fi
adb shell cmd connectivity airplane-mode enable
adb shell am force-stop "$pkg"
run_phase reopen
adb shell am force-stop "$pkg"
run_phase locked
if [[ -n ${CVU_TEST_SESSION_DIR:-} ]]; then
  request=(curl -fsS --cacert "$CVU_TEST_SESSION_DIR/fullchain.pem" -b "$CVU_TEST_SESSION_DIR/session")
  sessions="$CVU_PUBLIC_URL/api/v1/sessions"
  id=$("${request[@]}" "$sessions" | jq -er '.[] | select(.current == false) | .id')
  "${request[@]}" -X DELETE "$sessions/$id"
  adb shell cmd connectivity airplane-mode disable
  adb reverse tcp:18443 tcp:18443
  forwarded=1
  run_phase revoked
fi
