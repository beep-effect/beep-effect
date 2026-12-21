# PERIH-05 policy fingerprint closure review

Date: 2026-12-21

The standalone Nix prerequisite moves the lane-name schema to `CiLaneId.ts`
and shares its Nix plan through `CiNix.ts`. The canonical fingerprint writer
adds those two runtime imports to each of these existing seal tasks:

- `@beep/repo-cli#lint:policy-fingerprint:goals-doctor`
- `@beep/repo-cli#lint:policy-fingerprint:knowledge`
- `@beep/repo-cli#lint:policy-fingerprint:quality`

The declaration owner is `@beep/repo-cli`. The generated `turbo.json` diff
adds six input lines: the same two source paths in three declarations.
Commands, cache settings, dependencies, outputs, environment and the existing
inputs are unchanged. `standards/policy-tools.fingerprint.json` receives the
same six paths. This restores source-closure tracking for the new modules.

Reviewed byte digests:

| File | SHA-256 |
| --- | --- |
| `turbo.json` before regeneration | `01e9624796c7538bac2e654ca9a511ac04fdd9873ddaf7b3741b63683cea711c` |
| `turbo.json` after regeneration | `252aff7e856b5e5fc23188d0c813ff8db072b444e3470ecb4e780f15844efbf2` |
| `standards/policy-tools.fingerprint.json` after regeneration | `288c372ab32a86aad4c2484ea578efdc339455ce18696198bbc082a317ea19ed` |

`bun run beep lint policy-fingerprint --write` regenerated the declarations;
the subsequent `--check` reported `policy-fingerprint: current`.

`bun run beep cache audit` reported zero blocking findings, 1,860 unassessed
cached computations, and `REVIEW configuration-source-drift: turbo.json`.
The reviewed source change is the six input additions above. No blocking
subject drift requires re-recording a baseline, so the baseline rewrite
subject set is empty. No cache baseline, qualification, exception, coverage
floor or Fallow threshold is changed by this repair.
