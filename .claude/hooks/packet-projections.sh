#!/usr/bin/env bash
set -u

repo_root="${CLAUDE_PROJECT_DIR:-${CODEX_PROJECT_DIR:-$(git rev-parse --show-toplevel 2>/dev/null || pwd)}}"
cd "$repo_root" || exit 0

# Without installed dependencies both commands fail on module resolution;
# skip them instead of spending the SessionStart timeout on a known failure.
[ -d node_modules/effect ] || exit 0

# In cloud sessions the bootstrap reinstalls beside this hook, so the directory
# above can exist mid-install; its lock stamp says when the install is done.
if [ "${CLAUDE_CODE_REMOTE:-}" = "true" ] || [ "${BEEP_AGENT_HOST:-}" = "cloud" ]; then
  lock_hash="$({ sha256sum bun.lock || shasum -a 256 bun.lock; } 2>/dev/null | cut -d' ' -f1)"
  [ -n "$lock_hash" ] || exit 0
  [ "$(cat node_modules/.beep-cloud-bootstrap.lock.sha256 2>/dev/null)" = "$lock_hash" ] || exit 0
fi

# These files are ignored navigation aids. Failure stays non-blocking at
# session bootstrap; the canonical cheap gate reports projection failures.
refresh() {
  "$@" >/dev/null 2>&1 || printf '[packet-projections] `%s` failed (exit %s); run it to see the error.\n' "$*" "$?"
}
refresh bun run beep goals index --write
refresh bun run beep explore atlas --write
exit 0
