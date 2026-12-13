#!/bin/bash

# ==========================================
# MEOWSTIK STARTUP SCRIPT (Project Meow)
# ==========================================

set -euo pipefail

MEOWSTIK_DIR="/home/runner/Meowstik"
cd "$MEOWSTIK_DIR"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"
source "${SCRIPT_DIR}/scripts/screen-record.sh"

# Load environment variables (canonical vault first, then local overrides)
for envfile in "$HOME/.secrets/.env" "$SCRIPT_DIR/.env" "/mnt/MyDrive/.secrets/.env"; do
    if [ -f "$envfile" ]; then
        echo "🔑 MEOW: Loading env from $envfile"
        set -a
        # shellcheck disable=SC1090
        source "$envfile"
        set +a
    fi
done

# Use GitHub token from gh CLI if not already set
if [ -z "${GITHUB_TOKEN:-}" ] && command -v gh >/dev/null 2>&1; then
    export GITHUB_TOKEN="$(gh auth token 2>/dev/null || true)"
    [ -n "$GITHUB_TOKEN" ] && echo "🔑 MEOW: GitHub token loaded from gh CLI"
fi

LOG_DIR="/home/runner/logs"
PORT=5000
FRONTEND_PORT=5173

mkdir -p "$LOG_DIR"

echo "🐱 MEOW: Waking up Meowstik..."

# 1. Kill any existing processes on port 5000 (Backend) and 5173 (Frontend)
echo "🧹 MEOW: Clearing ports..."
fuser -k -n tcp "$PORT" 2>/dev/null || true
fuser -k -n tcp "$FRONTEND_PORT" 2>/dev/null || true
# Force kill any lingering node processes related to server
pkill -f "tsx server/index.ts" 2>/dev/null || true

# 2. Check for Chrome (Debug Enabled) and open Meowstik
CHROME_URL="http://localhost:$PORT"
if pgrep -f "google-chrome.*remote-debugging-port=9222" > /dev/null; then
    echo "🌐 MEOW: Debug-enabled Chrome is already running."
else
    echo "🌐 MEOW: Starting Chrome with remote debugging..."
    nohup google-chrome \
        --remote-debugging-port=9222 \
        --no-sandbox \
        --disable-setuid-sandbox \
         new-window "$CHROME_URL" \
        > "$LOG_DIR/chrome.log" 2>&1 &
fi

# 3. Open a log terminal window (larger font)
if command -v qterminal >/dev/null 2>&1; then
    echo "📟 MEOW: Opening qterminal for server logs..."
    nohup qterminal \
        --title "Meowstik Server Logs" \
        --font "Monospace,14" \
        --profile "MeowLogs" \
        -e "tail -f $LOG_DIR/server.log" \
        > /dev/null 2>&1 &
elif command -v lxterminal >/dev/null 2>&1; then
    echo "📟 MEOW: Opening Lxterminal for server logs..."
    nohup lxterminal \
        -T "Meowstik Server Logs" \
        -fa "Monospace" \
        -fs 14 \
        -e "tail -f $LOG_DIR/server.log" \
        > /dev/null 2>&1 &
else
    echo "📟 MEOW: No supported terminal (qterminal/xterm) found for logs."
fi

# 4. Start the Server
echo "🚀 MEOW: Launching Meowstik Core..."
NODE_OPTIONS="--max-old-space-size=4096" PORT="$PORT" pnpm run dev 2>&1 | tee -a "$LOG_DIR/server.log"

# Mount Google Drive if not already mounted
if ! mountpoint -q /mnt/GoogleDrive 2>/dev/null; then
  sudo mkdir -p /mnt/GoogleDrive
  rclone mount gdrive: /mnt/GoogleDrive --daemon --vfs-cache-mode minimal --allow-other &
  sleep 3
  echo "✅ Google Drive mounted at /mnt/GoogleDrive"
fi

# Restore service account key from Drive if missing
if [ ! -f /home/runner/workspace/Meowstik/meowstik-key.json ]; then
  cp /mnt/MyDrive/meowstik-cbb27-afe183166910.json /home/runner/workspace/Meowstik/meowstik-key.json
  echo "✅ meowstik-key.json restored from Drive"
fi
