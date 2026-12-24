#!/usr/bin/env bash
# SessionStart: print one line when node_modules does not match package.json or
# the typecheck compiler is unpatched. Silent when healthy, never blocks, and
# never runs the beep CLI, whose own imports are what a stale install breaks.
set -u

repo_root="${CLAUDE_PROJECT_DIR:-${CODEX_PROJECT_DIR:-$(git rev-parse --show-toplevel 2>/dev/null || pwd)}}"
cd "$repo_root" 2>/dev/null || exit 0
[ -f package.json ] || exit 0

cli_dir="packages/tooling/tool/cli"

report() {
  printf '[install-guard] %s. On a trusted branch, run `%s` before any beep command or type check.\n' "$1" "$2"
  exit 0
}

# The cloud bootstrap installs beside this hook and reports its own failures.
# Its stamps say when the install and then the compiler patch have finished.
if [ "${CLAUDE_CODE_REMOTE:-}" = "true" ] || [ "${BEEP_AGENT_HOST:-}" = "cloud" ]; then
  lock_hash="$({ sha256sum bun.lock || shasum -a 256 bun.lock; } 2>/dev/null | cut -d' ' -f1)"
  [ -n "$lock_hash" ] || exit 0
  [ "$(cat node_modules/.beep-cloud-bootstrap.lock.sha256 2>/dev/null)" = "$lock_hash" ] || exit 0
  [ -f node_modules/.beep-cloud-bootstrap.prepare.sha256 ] || exit 0
fi

[ -d node_modules ] || report "dependencies are not installed" "bun install --frozen-lockfile"

catalog_pin() {
  awk -v key="\"$1\":" '
    /^  "catalog": *\{/ { inside = 1; next }
    inside && /^  \}/ { exit }
    inside && $1 == key { gsub(/[",]/, "", $2); print $2; exit }
  ' package.json
}

installed_version() {
  grep -o '"version": *"[^"]*"' "node_modules/$1/package.json" 2>/dev/null | head -n 1 | cut -d'"' -f4
}

for package in effect @effect/tsgo tsrs; do
  pin="$(catalog_pin "$package")"
  case "$pin" in
    [0-9]*) ;;
    *) continue ;;
  esac
  installed="$(installed_version "$package")"
  [ "$installed" = "$pin" ] ||
    report "stale install: $package is ${installed:-missing}, package.json pins $pin" "bun install --frozen-lockfile"
done

missing=0
first_missing=""
for link in $(grep -oE '"@beep/[^"]+": *"workspace:' "$cli_dir/package.json" 2>/dev/null | cut -d'"' -f2); do
  if [ ! -e "node_modules/$link/package.json" ] && [ ! -e "$cli_dir/node_modules/$link/package.json" ]; then
    missing=$((missing + 1))
    first_missing="${first_missing:-$link}"
  fi
done
[ "$missing" -eq 0 ] ||
  report "stale install: $missing workspace link(s) of the beep CLI missing, first $first_missing" "bun install --frozen-lockfile"

tsgo_pin="$(catalog_pin @effect/tsgo)"
if [ -z "$tsgo_pin" ] || [ -z "$(catalog_pin tsrs)" ]; then
  exit 0
fi
compiler="$(node_modules/.bin/tsrs --version 2>/dev/null | head -n 1)"
case "$compiler" in
  *"+effect-tsgo.$tsgo_pin "*) ;;
  "") report "tsrs --version printed nothing, so the typecheck compiler is unproven" "bun run prepare" ;;
  *) report "the typecheck compiler lacks the +effect-tsgo.$tsgo_pin patch and can pass code that fails in CI" "bun run prepare" ;;
esac
exit 0
