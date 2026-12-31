#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
REMOTE="${MEOWSTIK_SYNC_REMOTE:-gdrive:!SYNC}"
LOCAL="${MEOWSTIK_SYNC_LOCAL:-$ROOT/!SYNC}"
APPLY=0
RESYNC=0

usage() {
  cat <<'EOF'
Usage: scripts/sync-docs.sh [--apply] [--resync] [--remote PATH] [--local PATH]

The default is a dry run. --apply performs a bidirectional rclone bisync.
Before applying, both sides are copied into a timestamped .history snapshot.
Use --resync only for the first run or after deleting the bisync state.
EOF
}

while (($#)); do
  case "$1" in
    --apply) APPLY=1 ;;
    --resync) RESYNC=1 ;;
    --remote)
      [[ $# -ge 2 ]] || { echo "--remote requires a value" >&2; exit 2; }
      REMOTE="$2"
      shift
      ;;
    --local)
      [[ $# -ge 2 ]] || { echo "--local requires a value" >&2; exit 2; }
      LOCAL="$2"
      shift
      ;;
    --help|-h) usage; exit 0 ;;
    *) echo "Unknown option: $1" >&2; usage >&2; exit 2 ;;
  esac
  shift
done

command -v rclone >/dev/null || {
  echo "Missing required command: rclone" >&2
  exit 1
}

mkdir -p "$LOCAL/Galatea" "$LOCAL/meowstik" "$LOCAL/.history"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
HISTORY="$LOCAL/.history/$STAMP"
EXCLUDES=(--exclude '/.history/**')
MODE=(--verbose --check-access "${EXCLUDES[@]}")
((RESYNC)) && MODE+=(--resync)
((APPLY)) || MODE+=(--dry-run)

if ((APPLY)); then
  mkdir -p "$HISTORY/local" "$HISTORY/drive"
  rclone copy "$LOCAL" "$HISTORY/local" "${EXCLUDES[@]}"
  rclone copy "$REMOTE" "$HISTORY/drive" "${EXCLUDES[@]}"
  echo "Snapshots saved under $HISTORY"
fi

rclone bisync "$LOCAL" "$REMOTE" "${MODE[@]}"
