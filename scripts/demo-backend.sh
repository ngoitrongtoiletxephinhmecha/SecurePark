#!/usr/bin/env bash
set -euo pipefail

if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
  printf '%s\n' 'Terminal hiện tại chưa nhận Node.js hoặc npm. Trên Windows, mở Git Bash rồi chạy lại script.' >&2
  exit 1
fi

repo_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
cd -- "$repo_dir/backend"

if [[ ! -f .env ]]; then
  cp .env.example .env
fi

# Read dotenv with Node so quoting and JSON values are preserved.
api_port="$(
  node --env-file=.env -e '
    try {
      const database = new URL(process.env.DATABASE_URL);
      const localHosts = ["localhost", "127.0.0.1", "[::1]"];
      if (!localHosts.includes(database.hostname) || database.pathname !== "/securepark") {
        throw new Error();
      }
    } catch {
      console.error("Script demo cần DATABASE_URL trỏ đến database securepark trên máy này.");
      process.exit(1);
    }
    process.stdout.write(process.env.PORT || "3000");
  '
)"

if ! (cd -- "$repo_dir" && docker compose --profile mail up -d --wait); then
  printf '%s\n' 'Kiểm tra Docker Desktop đã chạy rồi thử lại.' >&2
  exit 1
fi

if [[ ! -d node_modules ]]; then
  npm ci
fi

export NODE_ENV=development
export MAIL_TRANSPORT=mailpit
export MAILPIT_URL=http://127.0.0.1:8025
export DEMO_ACCOUNTS_ENABLED=true

npm run prisma:generate
npm run prisma:migrate:deploy
npm run prisma:seed

printf '\nAPI: http://localhost:%s/health\nHộp thư demo: http://localhost:8025/\n\n' "$api_port"
exec npm run start:dev
