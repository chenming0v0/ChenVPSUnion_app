#!/usr/bin/env bash
set -euo pipefail
workspace=$(mktemp -d)
ssh-keygen -q -N '' -t ed25519 -f "$workspace/host"
ssh-keygen -q -N '' -t ed25519 -f "$workspace/client"
export CVU_TEST_SSH_KEY="$workspace/client"
export CVU_TEST_SSH_PORT=22581
CVU_TEST_SSH_USER=$(id -un)
CVU_TEST_SSH_FINGERPRINT=$(ssh-keygen -lf "$workspace/host.pub" -E sha256 | awk '{print $2}')
export CVU_TEST_SSH_USER CVU_TEST_SSH_FINGERPRINT
cat > "$workspace/sshd_config" <<CONFIG
ListenAddress 127.0.0.1
Port $CVU_TEST_SSH_PORT
HostKey $workspace/host
PidFile $workspace/sshd.pid
AuthorizedKeysFile $workspace/client.pub
AllowUsers $CVU_TEST_SSH_USER
PubkeyAuthentication yes
PasswordAuthentication no
KbdInteractiveAuthentication no
StrictModes no
UsePAM yes
DisableForwarding yes
CONFIG
sudo mkdir -p /run/sshd
sudo /usr/sbin/sshd -f "$workspace/sshd_config"
trap 'sudo kill "$(cat "$workspace/sshd.pid")"' EXIT
cd backend
go test -count=1 -race -run '^TestLiveOpenSSH$' -v ./internal/control
