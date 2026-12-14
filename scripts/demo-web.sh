#!/usr/bin/env bash
set -euo pipefail

if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
  printf '%s\n' 'Terminal hiện tại chưa nhận Node.js hoặc npm. Trên Windows, mở Git Bash rồi chạy lại script.' >&2
  exit 1
fi

repo_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
cd -- "$repo_dir/web"

if [[ ! -f node_modules/jsqr/dist/jsQR.js ]]; then
  npm ci
fi

exec node server.mjs
