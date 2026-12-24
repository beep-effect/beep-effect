# Session install guard cache review

This is the review basis for rewriting `standards/cache-baseline/_root.json` in
PR #3830. The reviewed tree is `279d2b49209abee121e81ff61857ff76f6e2e1be`, which
contains `main` at `94b159e4d87eb70cf681a54a10cc7807bc09a06b`. The baseline is
written only by `beep cache baseline`, after an independent reviewer approves
this document, the request and the raw audit.

## What changed

The PR changes two recorded inputs of the root subject `//`:

| Input | Reviewed SHA-256 | Current SHA-256 |
| --- | --- | --- |
| `turbo.json` source | `43cbd9e1b17d32b73fc9bffa9e2cf58645a541fcc7f0913e318e72b26809ffb6` | `2dc0bd9b2f93517fca8b7f3b65ac362c77998e2cbc1165f7c93f3f293f0a8432` |
| `commandDigest` of every root node | `794ee120e513665cd2ad16079d96042dccba16c112fb9ef4447de4b69dccb58e` | `d60603ac2f1147c5c3f808d13881da869e5581d7d9c951eea6f8b244adfd682b` |

**`turbo.json`.** The canonical policy-fingerprint writer added
`packages/tooling/tool/cli/src/commands/Toolchain/Toolchain.identity.ts` to four
seal inputs: `goals-doctor`, `knowledge`, `lint-deprecated-apis` and `quality`.
Removing those four entries from the parsed file reproduces the `turbo.json` on
`main` exactly.

**`commandDigest`.** The census hashes the whole scripts block of a workspace,
not the script of one task, so one changed script moves the digest of every node
in that workspace. The only changed root script is `prepare`. It now continues to
`effect-tsgo patch --tsrs` when the backup prune fails. Hashing the current
scripts with the `prepare` string from `main` gives the reviewed digest again.
`prepare` is an install lifecycle script and is not one of the 59 root nodes.

## Census comparison

Against the recorded baseline, the current census has:

- 59 root nodes, none added and none removed;
- no change to any root node's command, dependencies or configuration, which
  covers its inputs, environment, outputs and cache flag;
- the same global configuration;
- one changed Turbo source, the root `turbo.json`.

`beep cache audit --json` reports 38 findings and exits 1. Of these, 37 are
blocking `configuration-drift` findings, one for each root node with caching on,
and all come from the `commandDigest` change. The other is the non-blocking
`configuration-source-drift` finding for `turbo.json`. No finding names a
workspace package, so no package baseline needs a rewrite. The audit ran with
`TURBO_CONCURRENCY` unset, on `16488ae2b962d1928bd0068a679dba6190ce5aac`. The census ran on the reviewed
tree, which differs from that commit only in `.claude/settings.json`.

## Request

`docs/reports/session-install-guard-cache-baseline-request-2026-12-23.json`
covers only `//`. Its `previous` digest is the current file,
`1d3d15c3cc4517cd8b06c06a685915b84139d124cb13e70f1ff18dc8a4e8d57e`.

The scope `[@beep/identity#lint, @beep/types#lint]`, the profile
`local-linux-x64-bun1.4.5` and the epoch `qualification-v3` stay as they are. The
qualification ledger is not touched. This review grants no qualification,
exception, activation or runtime reuse.
