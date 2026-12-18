#!/usr/bin/env bash
set -euo pipefail
container=$(docker run -d --rm --network none alpine:3.22 sleep 120)
trap 'docker stop -t 1 "$container" >/dev/null' EXIT
export CVU_TEST_CONTAINER="$container"
cd agent
go test -count=1 -race -run '^TestLiveContainerPTY$' -v ./internal/engine
