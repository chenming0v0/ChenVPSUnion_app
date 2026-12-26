#!/usr/bin/env bash
set -euo pipefail
volume=$(docker volume create)
container=''
cleanup() {
  if [[ -n $container ]]; then
    docker unpause "$container" >/dev/null 2>&1 || true
    docker container rm --force "$container" >/dev/null
  fi
  docker volume rm "$volume" >/dev/null
}
trap cleanup EXIT
# 强制停止后仍需检查退出码并重新启动，容器统一在退出时清理。
container=$(docker run -d --network none -v "$volume:/data" alpine:3.22 sleep 180)
export CVU_TEST_CONTAINER="$container" CVU_TEST_VOLUME="$volume"
cd agent
go test -count=1 -race -run '^TestLive' -v ./internal/engine
