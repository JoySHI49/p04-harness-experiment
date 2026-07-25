#!/usr/bin/env bash
#
# check-architecture.sh — enforce layer boundaries between
# main / preload / renderer / services (+ shared).
#
# Allowed dependencies:
#   main     -> services, shared, electron, node builtins
#   preload  -> shared, electron
#   renderer -> shared only (talks to main via window.knowledgeBase IPC bridge)
#   services -> services, shared, node builtins (NO electron)
#   shared   -> nothing (pure types/constants)
#
# Exits non-zero if any violation is found.

set -u

SRC="$(cd "$(dirname "$0")/.." && pwd)/src"
violations=0

# Matches the start of an import: `import ... from '...'`, `import('...')`,
# `export ... from '...'`, or `require('...')`.
IMPORT="(from[[:space:]]+|import[[:space:]]*\(|require[[:space:]]*\()[\"']"

NODE_BUILTINS="(node:)?(fs|path|os|child_process|crypto|net|http|https|url|stream|util|events|worker_threads|zlib|tty|readline)"

# check <layer-dir> <target-regex> <rule description>
check() {
  local dir="$1" target="$2" rule="$3"
  local matches
  matches=$(grep -rnE "${IMPORT}${target}" "$SRC/$dir" \
    --include='*.ts' --include='*.tsx' 2>/dev/null)
  if [ -n "$matches" ]; then
    echo "VIOLATION: $rule"
    echo "$matches" | sed "s|^$SRC/||; s|^|    |"
    echo
    violations=$((violations + 1))
  fi
}

# Regex fragments for importing a given layer via relative path or tsconfig alias.
layer() { echo "((\.\./)+$1(/|[\"'])|@$1/)"; }

echo "Checking architecture boundaries in $SRC"
echo

# --- renderer: UI only, everything else goes through the preload bridge ---
check renderer "$(layer main)"       "renderer must not import from main"
check renderer "$(layer preload)"    "renderer must not import from preload"
check renderer "$(layer services)"   "renderer must not import from services (use window.knowledgeBase)"
check renderer "electron[\"'/]"      "renderer must not import electron"
check renderer "${NODE_BUILTINS}[\"'/]" "renderer must not import node builtins"

# --- services: business logic, no electron and no UI ---
check services "$(layer main)"       "services must not import from main"
check services "$(layer preload)"    "services must not import from preload"
check services "$(layer renderer)"   "services must not import from renderer"
check services "electron[\"'/]"      "services must not import electron"

# --- preload: thin bridge, only electron + shared ---
check preload "$(layer main)"        "preload must not import from main"
check preload "$(layer renderer)"    "preload must not import from renderer"
check preload "$(layer services)"    "preload must not import from services"
check preload "${NODE_BUILTINS}[\"'/]" "preload must not import node builtins directly"

# --- main: may use services/shared, but never UI code ---
check main "$(layer renderer)"       "main must not import renderer modules"
check main "$(layer preload)"        "main must not import preload modules"

# --- shared: pure types/constants, depends on nothing ---
check shared "$(layer main)"         "shared must not import from main"
check shared "$(layer preload)"      "shared must not import from preload"
check shared "$(layer renderer)"     "shared must not import from renderer"
check shared "$(layer services)"     "shared must not import from services"
check shared "electron[\"'/]"        "shared must not import electron"
check shared "${NODE_BUILTINS}[\"'/]" "shared must not import node builtins"

if [ "$violations" -gt 0 ]; then
  echo "Architecture check FAILED: $violations rule(s) violated."
  exit 1
fi

echo "Architecture check passed: no layer boundary violations."
