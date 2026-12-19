#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
REMOTE="${MEOWSTIK_SYNC_REMOTE:-gdrive:!SYNC}"
REPO_ROOT="${MEOWSTIK_REPO_ROOT:-$ROOT}"
PROJECTS_DIR="${MEOWSTIK_PROJECTS_DIR:-$ROOT/../projects}"
GALATEA_URL="${GALATEA_REPOSITORY:-https://github.com/jasonbender-c3x/galatea.git}"
GALATEA_DIR="${GALATEA_DIR:-$PROJECTS_DIR/galatea}"
APPLY=0

usage() {
  cat <<'EOF'
Usage: scripts/setup-sync.sh [--apply] [--remote PATH]

Creates the tracked !SYNC layout, verifies dependencies, and clones the
Galatea repository when its checkout is missing. Without --apply, only local
directories and checks are performed; repository cloning is not performed.
EOF
}

while (($#)); do
  case "$1" in
    --apply) APPLY=1 ;;
    --remote)
      [[ $# -ge 2 ]] || { echo "--remote requires a value" >&2; exit 2; }
      REMOTE="$2"
      shift
      ;;
    --help|-h) usage; exit 0 ;;
    *) echo "Unknown option: $1" >&2; usage >&2; exit 2 ;;
  esac
  shift
done

for command in git pnpm rclone; do
  command -v "$command" >/dev/null || {
    echo "Missing required command: $command" >&2
    exit 1
  }
done

mkdir -p "$REPO_ROOT/!SYNC/Galatea" "$REPO_ROOT/!SYNC/meowstik" \
  "$REPO_ROOT/!SYNC/.history" "$PROJECTS_DIR"

if [[ ! -d "$GALATEA_DIR/.git" ]]; then
  if ((APPLY)); then
    git clone "$GALATEA_URL" "$GALATEA_DIR"
  else
    echo "Dry run: would clone $GALATEA_URL to $GALATEA_DIR"
  fi
else
  echo "Galatea checkout found: $GALATEA_DIR"
fi

if ((APPLY)); then
  pnpm install --frozen-lockfile
else
  echo "Dry run: would run pnpm install --frozen-lockfile in $REPO_ROOT"
fi

cat <<EOF
Sync root: $REPO_ROOT/!SYNC
Drive path: $REMOTE

Next:
  scripts/sync-docs.sh --remote "$REMOTE"
  scripts/sync-docs.sh --remote "$REMOTE" --apply
EOF
