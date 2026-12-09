---
name: account-pool
description: >
  Manage the declarative fleet account pool through `bun run beep accounts pool`
  (plan, token, enroll, status) across the workstation and linked T3 Code fleet
  hosts. Use when capturing Claude setup-tokens into 1Password, previewing or
  enrolling provider instances, MCP servers, usage-limit failover, and per-plan
  CLI wrappers, or checking fleet instance and subscription tier status.
compatibility: KDE Plasma with kdialog, Bun, 1Password CLI (`op` shim), and the fleet SSH wrappers on PATH.
metadata:
  status: active
---

# Account pool

Manages every paid subscription and Console credit organization as its own T3 Code
provider instance across the workstation and linked T3 Code fleet machines
(excluding `grok-bot`), driven declaratively from the private manifest at
`~/.config/beep/account-pool.yaml` (committed example:
`docs/examples/account-pool.example.yaml`).

## Commands

```sh
# 1. Capture each Claude subscription's one-year setup-token into 1Password
bun run beep accounts pool token <plan>

# 2. Preview redacted changes on one host or the whole fleet
bun run beep accounts pool plan [--host <name>]

# 3. Preview enrollment with 1Password resolution, without writing anything
bun run beep accounts pool enroll --dry-run [--host <name> ...]

# 4. Enroll machines idempotently (backs up settings.json, writes atomically)
bun run beep accounts pool enroll [--host <name> ...]

# 5. Read back instance presence and Claude subscription tiers (no emails/orgs)
bun run beep accounts pool status [--host <name> ...]
```

## When to run each subcommand

- **`pool token <plan>`**: Run once per Claude plan (`gmail`, `pm`, `oip`, `krieg`)
  before the first enroll, or when rotating an expired setup-token. Opens the
  browser sign-in page on the workstation, collects the OAuth code through the
  masked KDE dialog, captures the token without echoing it, and writes it into
  1Password via `op` on stdin. Prints only `stored <ref>`.
- **`pool plan`**: Run before enrolling to confirm which T3 Code instances,
  MCP servers, `usageLimitFailover` pools, and CLI wrappers (`grokc`,
  `claude-<plan>`) differ from the manifest on each machine. Every secret is
  redacted.
- **`pool enroll`**: Run after adding or rotating a token, changing the failover
  order, updating shared MCP servers, or bringing up a machine. Safe to re-run:
  a second run reports `unchanged` for every converged item. Plans whose token
  is not in 1Password yet are skipped cleanly while everything else enrolls.
  Secrets travel over SSH on standard input only.
- **`pool status`**: Run after enrolling or whenever verifying fleet health.
  Reports `present` / `missing` for all ten provider instances and the plan tier
  only (`max_20x`, `signed-out`, `missing-wrapper`) for each `claude-<plan>`
  wrapper.

## Manual steps for the operator

1. **Four Claude `setup-token` sign-ins (once on the workstation):**
   Sign the default browser into each Claude account in turn and run
   `bun run beep accounts pool token <plan>` for `gmail`, `pm`, `oip`, and
   `krieg`.
2. **Two ChatGPT sign-ins per machine (in T3 Code UI):**
   After `pool enroll` creates the managed `codex_gmail` and `codex_gmail-2`
   instances on each machine, open **Settings → Providers** for each environment
   in T3 Code and sign in to each managed ChatGPT connection there. `pool enroll`
   never touches ChatGPT tokens.

## What `pool enroll` writes on each machine

- `~/.t3/userdata/settings.json` (timestamped backup beside it, atomic rename,
  all other keys and the default `claudeAgent` instance preserved):
  - 4 `claudeAgent` instances (`claude_<plan>`) sharing `~/.claude` with
    `CLAUDE_CODE_OAUTH_TOKEN` marked `sensitive: true`
  - 4 `acpRegistry` local instances (`credits_<plan>`) invoking
    `~/.local/bin/grokc <plan> agent stdio`
  - 2 `codex` managed instances (`codex_<plan>`)
  - Shared `mcpServers` (`alphaxiv`, `firecrawl`)
  - `usageLimitFailover` pools in manifest order (`claude-plans`,
    `console-credits`, `chatgpt-plans`) with `waitForReset: true`
- `~/.local/bin/grokc` (0755), `~/.grok-console/config.toml` (0644), and
  `~/.config/beep/account-pool/console-<plan>.key` (dir 0700, file 0600).
  Reports a machine missing the `grok` binary instead of installing one.
- `~/.local/bin/claude-<plan>` (0755) and
  `~/.config/beep/account-pool/claude-<plan>.token` (dir 0700, file 0600).
