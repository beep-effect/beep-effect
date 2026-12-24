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

> **Note:** For T3 Code fleet machines, [`account-pool`](../account-pool/SKILL.md) (`bun run beep accounts pool`) replaces this skill. Use `auth-environments` only for legacy bare-CLI logins or hosts outside the account pool (such as `grok-bot`).

Moves the Claude Code login (`--provider claude`, the default) or the Codex CLI
login (`--provider codex`, section 4) on the fleet hosts to an account with
quota left. The operator signs in at the workstation's own browser; the script
does the SSH, starts the official login command on each host and hands the URL
and code between that command and the operator's desktop. You pick the account
and watch the result.

## 1. Pick the account

```sh
bun run beep accounts                                           # which Claude and Codex account to use next
bun .claude/skills/auth-environments/scripts/auth_env.ts status
bun .claude/skills/auth-environments/scripts/auth_env.ts status --provider codex
```

`status` lists the account each host is signed in to now. A host that cannot be
reached within the 10 s ssh connect timeout prints `[host] unreachable:
<reason>`, shows `unreachable` in the summary, and makes the run exit 1; the
other hosts are still checked. Choose the account the board recommends for that
provider (`use`, `switch to` or `stay on`), and name it by its label, not by a
Palantiri number such as `codex #4`. When two accounts share an email the board
adds the plan, and when the plan may be the same too, the first six characters of
the account id, as `status --provider codex` prints them. For Codex, section 4 says
what to do when the recommended account is not the workstation's. Do not pick by
the highest percentage: the board weighs each
plan's size, so 30% of a large plan can rank ahead of 91% of a small one. If
the board recommends none, ask the operator with `AskUserQuestion`. Leave the
local DankStation login alone unless the operator asks: a local switch is plain
`claude auth login`.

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

`status --provider codex` runs `codex --version` and `codex login status` on
each host and prints one line per host: the login method (`ChatGPT`, `API key`)
or `not logged in`, the first six characters of the ChatGPT account id, and the
CLI version, for example `ChatGPT, account e3541b… (not this workstation's),
codex 0.174.0`. The account prefix is read on the host from `auth.json`'s
`account_id` field. Nothing else leaves the host: never print a host's
`~/.codex/auth.json` or any token from it. The workstation's own account
prefix, read from its local `~/.codex/auth.json`, is the reference; `bun run
beep accounts` shows that account's headroom.

`codex login status` says `Logged in using ChatGPT` even when the host's
refresh token has expired, so a host can read as logged in and still fail every
request. Sign it in again with `login --provider codex --force <host>`.

**Minimum CLI version.** A host whose `codex` is older than `CODEX_MIN_VERSION`
in the script (0.174.0, the oldest version the fleet ran without trouble on
2026-12-09) shows `needs codex 0.174.0 or newer: upgrade the CLI on this host` and
fails the run. `login` skips such a host: an old CLI cannot use the current
models (`gpt-6.2-sol`, effort `max`) and may refuse its own config. The script
never upgrades a CLI; tell the operator which host needs one. Raise the
constant when the fleet's working floor moves.

A host without the `codex` CLI prints `codex CLI not installed; skipped` and
shows `skipped (no codex CLI)` in the summary; it does not fail the run.
Nothing is installed remotely. The Claude path skips a host without `claude`
the same way.

`login --provider codex` takes no `--email`: the ChatGPT account signed in to
the workstation's default browser decides which plan the host joins. Tell the
operator which account the browser must hold before the run. A host already
logged in to the workstation's account is left alone unless you pass
`--force`; a host on another account, or signed out, gets a fresh login.
When either account id cannot be read (the workstation has no ChatGPT login,
or a host keeps its credentials elsewhere), a signed-in host is left alone
unless `--force`, even if it is on another account, and its summary says
`account not compared`. After a login, the account check is then best-effort:
the run fails only when the login itself failed or the host is still signed
out.

**When the board recommends an account other than the workstation's.** The
script knows nothing about the board: it skips and checks hosts against the
workstation CLI's own account only. Say the board recommends B while the
workstation and a host are on A. A plain `login` leaves that host on A and
prints `unchanged`. So move the hosts like this:

1. Get B's prefix: the first six characters of `usage.account.accountId` in B's
   row of `bun run beep accounts status --json`. If the row has no `accountId`,
   ask the operator which prefix is B's.
2. Run `status --provider codex`. Every host that does not show B's prefix has to
   move: a host on A, on a third account, or signed out. A line without a prefix
   cannot be compared, so move that host too.
3. Tell the operator that the browser must hold B, then run `login --provider
   codex --force <host> ...` with those hosts.
4. Expect `<-- expected account <A's prefix>…` for each of them, and exit
   code 1. The flag only says that the host is not on the workstation's account.
   It looks the same for B and for a wrong account, and nothing is undone.
   `<-- login failed` is a real failure.
5. Check that every moved host now shows B's prefix. Another prefix means the
   browser held another account: switch it and rerun with `--force <host>`.
6. Until the workstation is on B too, leave the hosts on B out of every later
   `login`. Even without `--force` it signs them in again, with whatever
   account the browser then holds.

Moving the workstation to B first makes the skip and the check correct, but
change that login only when the operator asks for it.

**One login per machine.** Each host signs in through its own device login and
holds its own tokens. Never copy `auth.json` between hosts or from the
workstation. Copied tokens share one refresh chain, so one machine's refresh
signs the others out. For each host it:

1. opens the same per-host SSH ControlMaster as the Claude path;
2. starts the official `codex login --device-auth` in a remote PTY;
3. reads the `openai.com` URL and the one-time code it prints, opens the URL
   with `xdg-open` and shows the code in a critical Plasma notification. The
   code never reaches stdout or a tool transcript. The operator signs in on the
   OpenAI page and enters the code;
4. waits up to 15 minutes for the command's `Successfully logged in` line. If
   the command exits without it (a denied or expired code), it starts a fresh
   device login, three attempts in all; it stops on a 15-minute timeout;
5. re-reads the status and prints a summary, flagging any host still signed
   out or on an account other than the workstation's.

Announce before the run: "a browser tab and a notification with a one-time code
will open per host; touch the YubiKey when it blinks". Never ask for or repeat
the code in chat. Running Codex sessions on a host pick up the new login on
their next start.

## Verification

```sh
bun test ./.claude/skills/auth-environments/scripts/auth_env.test.ts
```
