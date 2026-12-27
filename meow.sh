#!/bin/bash

# ==========================================
# MEOWSTIK STARTUP SCRIPT (Project Meow)
# ==========================================

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"
source "${SCRIPT_DIR}/scripts/screen-record.sh"

# Load environment variables (canonical vault first, then local overrides)
for envfile in "$HOME/.secrets/.env" "$SCRIPT_DIR/.env"; do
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

LOG_DIR="${MEOW_LOG_DIR:-$HOME/logs}"
PORT="${PORT:-5000}"
FRONTEND_PORT="${FRONTEND_PORT:-5173}"

if ! mkdir -p "$LOG_DIR" 2>/dev/null; then
    if ! command -v sudo >/dev/null 2>&1; then
        echo "❌ MEOW: Cannot create log directory $LOG_DIR and sudo is unavailable." >&2
        exit 1
    fi
    sudo mkdir -p "$LOG_DIR"
fi

# A previous sudo run may have left the directory or log file owned by root.
if [ ! -w "$LOG_DIR" ]; then
    sudo chown "$(id -u):$(id -g)" "$LOG_DIR"
fi
if [ -e "$LOG_DIR/server.log" ] && [ ! -w "$LOG_DIR/server.log" ]; then
    sudo chown "$(id -u):$(id -g)" "$LOG_DIR/server.log"
fi
touch "$LOG_DIR/server.log"

echo "🐱 MEOW: Waking up Meowstik..."

# 1. Kill any existing processes on port 5000 (Backend) and 5173 (Frontend)
echo "🧹 MEOW: Clearing ports..."
fuser -k -n tcp "$PORT" 2>/dev/null || true
fuser -k -n tcp "$FRONTEND_PORT" 2>/dev/null || true
# Force kill any lingering node processes related to server
pkill -f "tsx server/index.ts" 2>/dev/null || true

# 2. Start screen recording with desktop and microphone audio
DISPLAY_VALUE="${DISPLAY:-:0}"
if ! command -v pactl >/dev/null 2>&1; then
    echo "❌ MEOW: pactl is required to record desktop and microphone audio." >&2
    exit 1
fi
if ! command -v xdpyinfo >/dev/null 2>&1 || ! xdpyinfo -display "$DISPLAY_VALUE" >/dev/null 2>&1; then
    echo "❌ MEOW: Display $DISPLAY_VALUE is unavailable for screen recording." >&2
    exit 1
fi

default_sink="$(pactl get-default-sink 2>/dev/null || true)"
if [ -n "$default_sink" ] && pactl list short sources | awk -v expected="${default_sink}.monitor" '$2 == expected { found = 1 } END { exit !found }'; then
    SCREEN_RECORD_SYSTEM_AUDIO_SOURCE="${SCREEN_RECORD_SYSTEM_AUDIO_SOURCE:-${default_sink}.monitor}"
else
    SCREEN_RECORD_SYSTEM_AUDIO_SOURCE="${SCREEN_RECORD_SYSTEM_AUDIO_SOURCE:-$(detect_pulse_source 'monitor' || true)}"
fi
SCREEN_RECORD_MIC_AUDIO_SOURCE="${SCREEN_RECORD_MIC_AUDIO_SOURCE:-$(detect_pulse_source 'input' || true)}"
if [ -z "$SCREEN_RECORD_SYSTEM_AUDIO_SOURCE" ] || [ -z "$SCREEN_RECORD_MIC_AUDIO_SOURCE" ]; then
    echo "❌ MEOW: Could not identify both desktop-audio and microphone sources." >&2
    exit 1
fi
export SCREEN_RECORD_SYSTEM_AUDIO_SOURCE SCREEN_RECORD_MIC_AUDIO_SOURCE
RECORD_DIR="${MEOW_RECORD_DIR:-/mnt/scrnrec}"
echo "🎥 MEOW: Recording desktop audio from $SCREEN_RECORD_SYSTEM_AUDIO_SOURCE and microphone from $SCREEN_RECORD_MIC_AUDIO_SOURCE."
start_screen_recording "$DISPLAY_VALUE" "$RECORD_DIR" "$LOG_DIR"

# 3. Open Meowstik in Chrome without legacy remote debugging
CHROME_URL="http://localhost:$PORT"
if command -v google-chrome >/dev/null 2>&1; then
    echo "🌐 MEOW: Opening Meowstik in Chrome..."
    nohup google-chrome \
        --ozone-platform=x11 \
        --new-window "$CHROME_URL" \
        > "$LOG_DIR/chrome.log" 2>&1 &
else
    echo "⚠️ MEOW: google-chrome is unavailable; open $CHROME_URL manually."
fi

# 4. Open a log terminal window (larger font)
if command -v qterminal >/dev/null 2>&1; then
    echo "📟 MEOW: Opening qterminal for server logs..."
    nohup qterminal \
        --title "Meowstik Server Logs" \
        --font "Monospace,14" \
        --profile "MeowLogs" \
        -e "tail -F -- $LOG_DIR/server.log" \
        > /dev/null 2>&1 &
fi

# 5. Start the Server
echo "🚀 MEOW: Launching Meowstik Core..."
NODE_OPTIONS="--max-old-space-size=4096" PORT="$PORT" pnpm run dev 2>&1 | tee -a "$LOG_DIR/server.log"
