#!/usr/bin/env bash
set -euo pipefail
component=${1:?请指定 backend 或 agent}
case "$component" in
  backend) main=server; name=cvu ;;
  agent) main=cvu-agent; name=cvu-agent ;;
  *) exit 2 ;;
esac
mkdir -p bin
cd "$component"
for arch in amd64 arm64; do
  GOOS=linux GOARCH="$arch" CGO_ENABLED=0 go build -trimpath -ldflags='-s -w' -o "../bin/$name-linux-$arch" "./cmd/$main"
done
if [[ $component == agent ]]; then
  cd ../bin
  cp ../deploy/install-agent.sh .
  sha256sum cvu-agent-linux-* > SHA256SUMS
fi
