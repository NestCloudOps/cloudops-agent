#!/usr/bin/env bash
set -euo pipefail
[[ $(uname -sm) == 'Linux x86_64' ]]
stage=$(mktemp -d)
trap 'rm -rf -- "$stage"' EXIT
cp package.json pnpm-lock.yaml packaging/cloudops-agent.service "$stage/"
cp -r dist "$stage/"
(cd "$stage"; pnpm install --frozen-lockfile --prod --ignore-scripts)
mkdir -p "$stage/node/bin" release
cp "$(command -v node)" "$stage/node/bin/"
cp "$(dirname "$(command -v node)")/../LICENSE" "$stage/node/LICENSE"
cp packaging/install.sh release/
tar -C "$stage" -czf release/cloudops-agent-linux-amd64.tar.gz .
(cd release; sha256sum install.sh cloudops-agent-linux-amd64.tar.gz > SHA256SUMS)
