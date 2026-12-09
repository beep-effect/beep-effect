---
name: auth-environments
description: >
  Sign Claude Code in to a chosen Claude subscription, or the Codex CLI in to a
  ChatGPT plan, on every linked T3 fleet host (grok-bot, beep-worker,
  dankserver, tbk-worker, tom-pc-1-wsl). Use when an account hits its weekly
  limit, when `bun run beep accounts` shows the fleet's Claude or Codex account
  used up, when a host's Codex CLI is signed out, or on `/auth-environments`.
  Opens each host's sign-in page on the operator's desktop with the code to
  enter or a masked dialog for it, and verifies the result.
compatibility: KDE Plasma with kdialog, notify-send and Bun on the workstation, plus the canonical fleet SSH wrappers on its PATH.
metadata:
  status: active
---

# Auth environments

Moves the Claude Code login (`--provider claude`, the default) or the Codex CLI
login (`--provider codex`, section 4) on the fleet hosts to an account with
quota left. The operator signs in at the workstation's own browser; the script
does the SSH, starts the official login command on each host and hands the URL
and code between that command and the operator's desktop. You pick the account
and watch the result.

## 1. Pick the account

```sh
bun run beep accounts                                           # weekly headroom per Claude and Codex account
bun .claude/skills/auth-environments/scripts/auth_env.ts status
bun .claude/skills/auth-environments/scripts/auth_env.ts status --provider codex
```

`status` lists the account each host is signed in to now. A host that cannot
be reached within the 10 s ssh connect timeout prints `[host] unreachable:
<reason>`, shows `unreachable` in the summary, and makes the run exit 1; the
other hosts are still checked. Choose the account
with the most weekly headroom; if it is not obvious, ask the operator with
`AskUserQuestion`. Leave the local DankStation login alone unless the operator
asks: a local switch is plain `claude auth login`.

**The browser decides the account.** The OAuth page admits whichever claude.ai
account the default browser is signed in to; `--email` is only a hint. Before
the login run, tell the operator which account the browser must hold. If it
holds a different one, they either switch it or pick that account instead.

## 2. Log in

```sh
bun .claude/skills/auth-environments/scripts/auth_env.ts login --email <account>
```

Run it in the foreground with a long timeout (about 25 minutes); it serializes
hosts. Name the hosts or pass `--force` to limit or repeat the run. For each
host it:

1. opens a 1-hour per-host SSH ControlMaster (socket `cm-auth-<host>`) through the
   host's canonical wrapper. YubiKey hosts need one touch per hour, and the
   script says when. Initializes the dankserver agent if it is missing;
2. skips a host already on the account;
3. starts `claude auth login --claudeai` in a remote PTY and, the moment the
   URL appears, opens the browser tab **and** the masked KDE dialog together
   (plasma-sensitive-entry pipe helper). The operator authorizes and pastes the
   code into the dialog, and the code goes only to the remote PTY;
4. reopens both after a rejected code (three attempts in all) and stops on
   cancel or timeout;
5. re-reads `claude auth status` and prints a summary, flagging any host that
   landed on a different account than requested.

Announce before the run: "a browser tab and a KDE dialog will open per host;
touch the YubiKey when it blinks". Never ask for the code in chat.

## 3. After

- A host flagged `expected <account>` signed in with the browser's account.
  Fix the browser session and rerun with `--force <host>`.
- Running Claude sessions on a host may hold the old token. New T3 threads
  and turns pick up the new login.
- Logins last about 30 days (`loginExpiresAt`); expect to rerun this skill.
- Add a newly linked host to `HOSTS` in the script with its canonical wrapper.
  Never put IPs, tailnet names or environment ids here: the repository is
  public. The routes are in
  [remote-development-agents](../remote-development-agents/references/hosts.md).

## 4. ChatGPT / Codex

```sh
bun .claude/skills/auth-environments/scripts/auth_env.ts status --provider codex
bun .claude/skills/auth-environments/scripts/auth_env.ts login --provider codex [--force] [HOST ...]
```

`status --provider codex` runs `codex login status` on each host and prints
only the login method (`ChatGPT`, `API key`) or `not logged in`. Codex does not
print the account, so the method is all it shows; `bun run beep accounts` reads
the workstation's own Codex account and headroom. Never print a host's
`~/.codex/auth.json` or any token from it.

A host without the `codex` CLI prints `codex CLI not installed; skipped` and
shows `skipped (no codex CLI)` in the summary; it does not fail the run.
Nothing is installed remotely. The Claude path skips a host without `claude`
the same way.

`login --provider codex` takes no `--email`: the ChatGPT account signed in to
the workstation's default browser decides which plan the host joins. Tell the
operator which account the browser must hold before the run. A host already
logged in is left alone unless you pass `--force`, since the script cannot
tell which ChatGPT account it holds. For each host it:

1. opens the same per-host SSH ControlMaster as the Claude path;
2. starts the official `codex login --device-auth` in a remote PTY;
3. reads the `openai.com` URL and the one-time code it prints, opens the URL
   with `xdg-open` and shows the code in a critical Plasma notification. The
   code never reaches stdout or a tool transcript. The operator signs in on the
   OpenAI page and enters the code;
4. waits up to 15 minutes for the command's `Successfully logged in` line. If
   the command exits without it (a denied or expired code), it starts a fresh
   device login, three attempts in all; it stops on a 15-minute timeout;
5. re-reads `codex login status` and prints a summary, flagging any host still
   signed out.

Announce before the run: "a browser tab and a notification with a one-time code
will open per host; touch the YubiKey when it blinks". Never ask for or repeat
the code in chat. Running Codex sessions on a host pick up the new login on
their next start.

## Verification

```sh
bun test ./.claude/skills/auth-environments/scripts/auth_env.test.ts
```
