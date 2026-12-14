#!/usr/bin/env bash
# Run with: ./start-mac-linux.sh — installs, prepares the demo database and starts the app.
set -e
cd "$(dirname "$0")"

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is not installed. Install the LTS version from https://nodejs.org and run this again."
  exit 1
fi

[ -d node_modules ] || { echo "Installing dependencies (first run only)..."; npm install; }
npm run setup

echo
echo "Opening http://localhost:3000 - login: planner@factory.com / planner123"
( sleep 8; (open http://localhost:3000 || xdg-open http://localhost:3000) >/dev/null 2>&1 ) &
npm run dev
