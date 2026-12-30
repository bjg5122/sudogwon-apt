#!/bin/zsh
# 하루 한 번 실행해 실거래가 최근분을 갱신하고, 일일 한도 때문에 못 받은 단지 기본정보를 이어 받습니다.
# launchd 등에서 실행할 때도 동작하도록 Node 경로를 직접 지정합니다.
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="$HOME/.local/node/bin:$PATH"
mkdir -p data/logs
log="data/logs/ingest-$(date +%Y%m%d-%H%M).log"
npx tsx --env-file=.env.local scripts/ingest.ts >"$log" 2>&1
