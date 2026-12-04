#!/bin/sh
# build-adapters.sh — Emit LookLab plugin bundles for all 7 AI coding harnesses under dist/<format>/looklab/.
# Pure POSIX sh + awk. No Node, no Python, no jq required.
set -eu

ROOT="$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)"
OUT="$ROOT/dist"
FORMATS="native claude-code gemini-cli codex cursor copilot windsurf"

die()  { printf 'build-adapters: %s\n' "$*" >&2; exit 1; }
info() { printf '  %s\n' "$*"; }

copydir() {
  [ -d "$1" ] || return 0
  mkdir -p "$2"
  ( cd "$1" && tar cf - . ) | ( cd "$2" && tar xf - )
}

jval() {
  sed -n 's/.*"'"$2"'"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$1" | head -1
}

fm() {
  awk -v k="$2" '
    BEGIN { n = 0 }
    /^---[[:space:]]*$/ { n++; if (n >= 2) exit; next }
    n == 1 {
      if ($0 ~ "^" k ":[[:space:]]*") {
        sub("^" k ":[[:space:]]*", "")
        gsub(/^["'\'']|["'\'']$/, "")
        print; exit
      }
    }' "$1"
}

[ -f "$ROOT/plugin.json" ] || die "missing plugin.json"
if grep -q '\\"' "$ROOT/plugin.json"; then
  die "plugin.json must not contain escaped quotes"
fi

NAME="$(jval "$ROOT/plugin.json" name)"
DESC="$(jval "$ROOT/plugin.json" description)"
VER="$(tr -d '[:space:]' < "$ROOT/VERSION")"
[ -n "$NAME" ] || die "plugin.json missing name"
[ -n "$DESC" ] || die "plugin.json missing description"

# Validate every skill directory
for s in "$ROOT"/skills/*/; do
  [ -d "$s" ] || continue
  sn="$(basename "$s")"
  [ -f "$s/SKILL.md" ] || die "skills/$sn: missing SKILL.md"
  fn="$(fm "$s/SKILL.md" name)"
  [ "$fn" = "$sn" ] || die "skills/$sn: frontmatter name '$fn' != directory name"
  [ -n "$(fm "$s/SKILL.md" description)" ] || die "skills/$sn: missing description"
done

rm -rf "$OUT"
mkdir -p "$OUT"

for fmt in $FORMATS; do
  dest="$OUT/$fmt/$NAME"
  mkdir -p "$dest"
  case "$fmt" in
    native)
      cp "$ROOT/plugin.json" "$dest/plugin.json"
      copydir "$ROOT/assets" "$dest/assets"
      copydir "$ROOT/skills" "$dest/skills"
      mkdir -p "$dest/rules"
      {
        printf -- '---\n'
        printf 'trigger: model_decision\n'
        printf 'description: "Mandatory LookLab 6-phase workflow orchestrator, skill routing table, and workspace/credential isolation rules. ALWAYS read before designing, discovering, building, previewing, verifying, or provisioning any Looker hands-on lab."\n'
        printf -- '---\n\n'
        cat "$ROOT/AGENT.md"
      } > "$dest/rules/looklab-orchestrator.md"
      {
        printf -- '---\n'
        printf 'trigger: model_decision\n'
        printf 'description: "Non-negotiable LookLab pedagogy, role-gating, Looker route, multi-tenant API, and security guardrails. ALWAYS read before authoring lab-spec.json, LookML, verifiers, or provisioning manifests."\n'
        printf -- '---\n\n'
        cat "$ROOT/rules/lab-authoring-rules.md"
      } > "$dest/rules/lab-authoring-rules.md"
      ;;
    claude-code)
      mkdir -p "$dest/.claude-plugin"
      cat > "$dest/.claude-plugin/plugin.json" <<EOF
{
  "name": "$NAME",
  "version": "$VER",
  "description": "$DESC"
}
EOF
      cp "$ROOT/AGENT.md" "$dest/CLAUDE.md"
      copydir "$ROOT/skills" "$dest/skills"
      copydir "$ROOT/rules" "$dest/rules"
      ;;
    gemini-cli)
      cat > "$dest/gemini-extension.json" <<EOF
{
  "name": "$NAME",
  "version": "$VER",
  "description": "$DESC",
  "contextFileName": "GEMINI.md"
}
EOF
      cp "$ROOT/AGENT.md" "$dest/GEMINI.md"
      copydir "$ROOT/skills" "$dest/skills"
      copydir "$ROOT/rules" "$dest/rules"
      ;;
    codex)
      mkdir -p "$dest/.codex-plugin"
      cat > "$dest/.codex-plugin/plugin.json" <<EOF
{
  "name": "$NAME",
  "version": "$VER",
  "description": "$DESC"
}
EOF
      cp "$ROOT/AGENT.md" "$dest/AGENTS.md"
      copydir "$ROOT/skills" "$dest/skills"
      copydir "$ROOT/rules" "$dest/rules"
      ;;
    cursor)
      mkdir -p "$dest/.cursor/rules"
      {
        printf -- '---\ndescription: "%s"\nalwaysApply: false\n---\n\n' "$DESC"
        cat "$ROOT/AGENT.md"
        printf '\n\n'
        cat "$ROOT/rules/lab-authoring-rules.md"
      } > "$dest/.cursor/rules/$NAME.mdc"
      copydir "$ROOT/skills" "$dest/.cursor/skills"
      ;;
    copilot)
      mkdir -p "$dest/.github"
      {
        cat "$ROOT/AGENT.md"
        printf '\n\n'
        cat "$ROOT/rules/lab-authoring-rules.md"
      } > "$dest/.github/copilot-instructions.md"
      copydir "$ROOT/skills" "$dest/.github/skills"
      ;;
    windsurf)
      mkdir -p "$dest/.windsurf/rules"
      {
        cat "$ROOT/AGENT.md"
        printf '\n\n'
        cat "$ROOT/rules/lab-authoring-rules.md"
      } > "$dest/.windsurf/rules/$NAME.md"
      copydir "$ROOT/skills" "$dest/.windsurf/skills"
      ;;
  esac
  info "emitted $fmt -> dist/$fmt/$NAME"
done

printf 'build-adapters: built %s v%s for 7 harnesses.\n' "$NAME" "$VER"
