# Flake classifier policy cache review

This is a pre-write review proposal for phase 3a on integrated head
`e8abd15fc051288d3419929079c2de8000b900f3`, whose main parent is
`74e43a4a776307c498bb91984029407940c947c6`. No baseline writer has run.

The canonical policy-fingerprint writer adds only
`packages/tooling/tool/cli/src/internal/github/FlakeClass.ts` to the
`goals-doctor`, `knowledge` and `quality` declaration inputs and their three
Turbo seal inputs. The canonical fingerprint check passes. Each seal retains
both `CiLaneId.ts` and `CiNix.ts`; all six inputs remain. Comparing parsed
Turbo configuration after removing those three additions reproduces the
integrated head exactly, including TEST-10 transit edges. The package manifest
is unchanged. These graph-only seals add no executable census computation.

The coordinator supplied an independently reviewed root baseline from #3796
commit `f9c92eb16098f8e1dbed80cb65e7ca18cc6b4d1a`. Its exact patch hashes to
`a8c2551c4b145d0282427d243b198440862563ae55e48e8d66c0eb3ee7f6eeaa`.
The verified root bytes hash to
`301bb5086a79b241fe8f3e044ef98049aefc63ed2d607c4151e82af160e62581`
and have Git blob `aa0efb1e37974a72c4d451b5e026be4a0b6a09b4`.
The relay changes only 34 inherited schema-URL source digests and its review
stamp, preserving all 59 root nodes and global configuration. Those bytes
are reversible uncommitted baseline input; no branch integration or inherited
regeneration occurred. This review adopts that verified source inventory as
the starting point and independently checks it against this lane's census.

The first audit stopped before producing a report because the relayed root's
review basis was absent. The coordinator then authorized an exact temporary,
unstaged verification copy of that document, SHA-256
`3612f672df33d91e37b86bd9dacd1de35969c1fd21476906ac6bfcd0b8936b76`.
It is not part of this proposal or a file to commit. Its removal requires
verification that no retained baseline still references it.

With the verified temporary basis present, canonical `beep cache audit --json`
exits successfully: zero blocking findings, one non-blocking
`configuration-source-drift` finding for `turbo.json`, and 1,860 unassessed
computations. The census comparison finds zero changed, added or removed
executable nodes, unchanged global configuration and only one changed source:

| Source | Reviewed input SHA-256 | Current SHA-256 |
| --- | --- | --- |
| `turbo.json` | `e6f7e28eb7d404b3d4a2fa1a342106453b99ada73b1dbb2476e93f1f30fee4cd` | `43cbd9e1b17d32b73fc9bffa9e2cf58645a541fcc7f0913e318e72b26809ffb6` |

The proposed request covers only `//`. Its previous digest must be the verified
root input `301bb5086a79b241fe8f3e044ef98049aefc63ed2d607c4151e82af160e62581`.
It preserves every executable node, dependency, command, command digest, input,
environment setting, output and cache flag. No package baseline needs a
rewrite. In particular, `@beep/repo-cli` remains at
`008f35634716e827c127089221653907e702b2bf9d4a7593f7d08fff1fd266fb`.

Keep scope `[@beep/identity#lint, @beep/types#lint]`, historical profile
`local-linux-x64-bun1.4.5` and epoch `qualification-v3`. Process-only Bun 1.5.0
used for collection does not rename the profile. The qualification ledger
remains at `13067bf343f413b4cc99b4cefca3ce7d094a1f09247a54ffc20114e766d4d2bb`.
No qualification, exception, activation or runtime reuse is granted. All rollout
and historical hosted evidence gates remain open. Independent coordinator
review of this basis, request and raw audit is required before the canonical
baseline writer; no manual baseline edit is authorized.
