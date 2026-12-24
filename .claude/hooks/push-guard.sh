#!/usr/bin/env bash
# PreToolUse guard on Bash: refuses the pushes an agent may not make, so every
# other push runs without a prompt. Refused: a force push, a push of every
# branch or tag, a push to or deletion of `main`, a push of `refs/tags/...`, and
# a push naming no destination when the checkout is on `main` or its branch
# cannot be named. Exit 2 hands the refusal back to the agent and the command
# does not run. The guard fails closed: a command that mentions `push` and holds
# a here-document, a substitution, `eval`, `sh -c`, a line continuation, an alias
# or `xargs` is refused, unless every program in it is proven to run nothing
# else. A payload that spells neither `push` nor `git`, once quotes,
# backslashes, `$`, brackets, separators, blanks and escaped line breaks are taken
# out (`pu''sh` and `$(echo pu)sh` are `push`), and holds no escape code
# (`$'\x67it'`), never starts Bun; a checkout
# without the program, or without Bun, lets every command run.
# Rules and what they do not catch: packages/tooling/tool/cli/src/commands/Git/PushGuard.ts
set -u
payload="$(cat 2>/dev/null || true)"
squeezed="$(printf '%s' "$payload" | sed 's/\\[nt]//g' | tr -d "'\"\\\\\$(){}\`;&| \t")"
case "$squeezed" in
  *push* | *git*) ;;
  *)
    case "$payload" in
      *\\[0-7xuU]*) ;;
      *) exit 0 ;;
    esac
    ;;
esac
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" 2>/dev/null && pwd)" || exit 0
root="$(cd "$here/../.." && pwd)" || exit 0
entry="$root/packages/tooling/tool/cli/src/commands/Git/PushGuard.hook.entry.ts"
[ -f "$entry" ] || exit 0
PATH="$HOME/.local/share/mise/shims:$PATH"
command -v bun >/dev/null 2>&1 || exit 0
said="$(printf '%s' "$payload" | (cd "$root" && bun "$entry") 2>/dev/null)" || exit 0
[ -n "$said" ] || exit 0
printf '%s\n' "$said" >&2
exit 2
