#!/usr/bin/env bash
set -euo pipefail
volume=$(docker volume create)
container=''
cleanup() {
  if [[ -n $container ]]; then
    docker unpause "$container" >/dev/null 2>&1 || true
    docker stop -t 1 "$container" >/dev/null
  fi
  docker volume rm "$volume" >/dev/null
}
trap cleanup EXIT
container=$(docker run -d --rm --network none -v "$volume:/data" alpine:3.22 sleep 180)
export CVU_TEST_CONTAINER="$container" CVU_TEST_VOLUME="$volume"
cd agent
go test -count=1 -race -run '^TestLive' -v ./internal/engine
