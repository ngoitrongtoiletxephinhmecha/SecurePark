#!/usr/bin/env bash
set -euo pipefail

if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
  printf '%s\n' 'Terminal hiện tại chưa nhận Node.js hoặc npm. Trên Windows, mở Git Bash rồi chạy lại script.' >&2
  exit 1
fi

repo_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
cd -- "$repo_dir/mobile"

if [[ ! -f .env ]]; then
  cp .env.example .env
fi

if [[ ${1:-} && $1 != -* ]]; then
  case "$1" in
    http://*|https://*) export EXPO_PUBLIC_API_URL="$1" ;;
    *:*) export EXPO_PUBLIC_API_URL="http://$1" ;;
    *) export EXPO_PUBLIC_API_URL="http://$1:3000" ;;
  esac
  shift
fi

if [[ ! -d node_modules ]]; then
  npm ci
fi

if [[ $# -eq 0 ]]; then
  set -- --lan
fi

# Expo may need npm's global package directory to find ngrok on Windows.
if [[ " $* " == *" --tunnel ngrok "* && -z ${NODE_PATH:-} ]]; then
  export NODE_PATH="$(npm root -g | tr -d '\r')"
fi

exec npm run start -- "$@"
