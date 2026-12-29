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
# (`$'\x67it'`), never starts Bun. When the guard program cannot run (its file or
# Bun is missing, or it stops with an error), a payload that mentions `push` or
# holds an escape code, a `$` or a backtick is refused, and any other git
# command runs, so a checkout without an install can still run `git status`.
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

unchecked() {
  case "$squeezed" in
    *push*) ;;
    *)
      case "$payload" in
        *\\[0-7xuU]* | *\$* | *\`*) ;;
        *) exit 0 ;;
      esac
      ;;
  esac
  printf 'Refused: the push guard could not check this command, because %s. Run `bun install` in the checkout, or tell the operator that the guard is broken. A command without `push`, `$` and backticks still runs.\n' "$1" >&2
  exit 2
}

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" 2>/dev/null && pwd)" || unchecked "its own folder cannot be read"
root="$(cd "$here/../.." && pwd)" || unchecked "its checkout cannot be read"
entry="$root/packages/tooling/tool/cli/src/commands/Git/PushGuard.hook.entry.ts"
[ -f "$entry" ] || unchecked "its program is missing"
PATH="$HOME/.local/share/mise/shims:$PATH"
command -v bun >/dev/null 2>&1 || unchecked "Bun is not installed"
said="$(printf '%s' "$payload" | (cd "$root" && bun "$entry") 2>/dev/null)" || unchecked "its program stopped with an error"
[ -n "$said" ] || exit 0
printf '%s\n' "$said" >&2
exit 2
