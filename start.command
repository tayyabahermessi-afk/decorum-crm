#!/bin/bash
# Starts Decorum and opens it in your browser.
cd "$(dirname "$0")" || exit 1

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is not installed. Download Node 24 from https://nodejs.org and run this again."
  read -r -p "Press Enter to close." _; exit 1
fi
MAJOR=$(node -p "process.versions.node.split('.')[0]")
if [ "$MAJOR" -lt 22 ]; then
  echo "You have Node $(node -v). Decorum needs Node 24. Download it from https://nodejs.org and run this again."
  read -r -p "Press Enter to close." _; exit 1
fi

echo "Installing packages..."
npm install --silent || { read -r -p "npm install failed. Press Enter to close." _; exit 1; }

PORT=${PORT:-8080}
echo "Starting Decorum on http://localhost:$PORT  (close this window or press Ctrl+C to stop)"
( sleep 2; open "http://localhost:$PORT" ) &
PORT=$PORT node --no-warnings server.js
