#!/bin/sh
# install.sh — Universal LookLab plugin installer for 7 AI coding harnesses.
# Pure POSIX sh. Supports --harness, --scope, --dry-run, --uninstall.
set -eu

ROOT="$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)"
HARNESS="auto"
SCOPE="global"
DRY_RUN=0
UNINSTALL=0
RECEIPT_DIR="${HOME}/.looklab"
RECEIPT_FILE="${RECEIPT_DIR}/installed_paths.txt"

usage() {
  cat <<'EOF'
LookLab — Universal Plugin Installer

USAGE
  sh tools/install.sh [options]

OPTIONS
  --harness <v>   auto (default) | antigravity | claude-code | gemini-cli |
                  codex | cursor | copilot | windsurf | all
  --scope <v>     global (default) | project ($PWD)
  --dry-run       Print planned actions without writing files
  --uninstall     Remove previously installed LookLab plugin copies
  -h, --help      Show this help text
EOF
}

while [ $# -gt 0 ]; do
  case "$1" in
    --harness)   HARNESS="$2"; shift 2 ;;
    --scope)     SCOPE="$2"; shift 2 ;;
    --dry-run)   DRY_RUN=1; shift ;;
    --uninstall) UNINSTALL=1; shift ;;
    -h|--help)   usage; exit 0 ;;
    *)           printf 'Unknown flag: %s\n' "$1" >&2; exit 1 ;;
  esac
done

if [ "$UNINSTALL" -eq 1 ]; then
  if [ ! -f "$RECEIPT_FILE" ]; then
    printf 'No LookLab install receipt found at %s\n' "$RECEIPT_FILE"
    exit 0
  fi
  while IFS= read -r p; do
    [ -n "$p" ] || continue
    if [ "$DRY_RUN" -eq 1 ]; then
      printf '[dry-run] rm -rf %s\n' "$p"
    else
      rm -rf "$p"
      printf 'Removed %s\n' "$p"
    fi
  done < "$RECEIPT_FILE"
  [ "$DRY_RUN" -eq 1 ] || rm -f "$RECEIPT_FILE"
  exit 0
fi

# Ensure adapters are built
if [ ! -d "$ROOT/dist/native/looklab" ]; then
  if [ "$DRY_RUN" -eq 1 ]; then
    printf '[dry-run] sh %s/tools/build-adapters.sh\n' "$ROOT"
  else
    sh "$ROOT/tools/build-adapters.sh"
  fi
fi

detect_harnesses() {
  found=""
  [ -d "$HOME/.gemini" ] && found="$found antigravity"
  [ -d "$HOME/.claude" ] && found="$found claude-code"
  command -v gemini >/dev/null 2>&1 && found="$found gemini-cli"
  [ -d "$HOME/.codex" ] && found="$found codex"
  [ -d "$HOME/.cursor" ] && found="$found cursor"
  [ -d "$HOME/.copilot" ] && found="$found copilot"
  [ -d "$HOME/.codeium/windsurf" ] && found="$found windsurf"
  if [ -z "$found" ]; then
    found="antigravity"
  fi
  printf '%s' "$found"
}

if [ "$HARNESS" = "all" ]; then
  TARGETS="antigravity claude-code gemini-cli codex cursor copilot windsurf"
elif [ "$HARNESS" = "auto" ]; then
  TARGETS="$(detect_harnesses)"
else
  TARGETS="$HARNESS"
fi

install_one() {
  h="$1"
  src_fmt="$h"
  [ "$h" = "antigravity" ] && src_fmt="native"
  src="$ROOT/dist/$src_fmt/looklab"

  if [ "$SCOPE" = "project" ]; then
    base="$PWD"
  else
    base="$HOME"
  fi

  case "$h" in
    antigravity) dest="$base/.gemini/config/plugins/looklab" ;;
    claude-code) dest="$base/.claude/plugins/looklab" ;;
    gemini-cli)  dest="$base/.gemini/extensions/looklab" ;;
    codex)       dest="$base/.codex/plugins/looklab" ;;
    cursor)      dest="$base/.cursor/looklab" ;;
    copilot)     dest="$base/.copilot/looklab" ;;
    windsurf)    dest="$base/.codeium/windsurf/looklab" ;;
    *)           printf 'Unsupported harness: %s\n' "$h" >&2; exit 1 ;;
  esac

  if [ "$DRY_RUN" -eq 1 ]; then
    printf '[dry-run] install %s -> %s\n' "$h" "$dest"
    return 0
  fi

  mkdir -p "$dest" "$RECEIPT_DIR"
  ( cd "$src" && tar cf - . ) | ( cd "$dest" && tar xf - )
  printf '%s\n' "$dest" >> "$RECEIPT_FILE"
  printf 'Installed LookLab for %s -> %s\n' "$h" "$dest"
}

for t in $TARGETS; do
  install_one "$t"
done
