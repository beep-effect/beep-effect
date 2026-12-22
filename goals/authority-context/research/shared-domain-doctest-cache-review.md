# Shared domain doctest cache review

The authority examples add the first executable doctests to `@beep/shared-domain`.
The package script generator added two entries to
`packages/shared/domain/package.json`. Its SHA-256 changed from
`94e7a0592ae5b7569665472bf8ab2d81f0ea96cae6e18656526feff39258c2f4` to
`db8f3089e531febc1811e2592119d5c2ee6a63f561f41200fe28caac08fa3c42`.
No other manifest entry changed.

## Existing computations

The command digest covers the sorted entries of the package scripts table.
Adding the pair changes the digest from
`c1d9ed220c12ec328e7d87bac4d1795b031959d1cdf31059eb8b15beaf901633` to
`ef4e37d1f0dba9b62fe993fe5b55e1ea00f231c2f0a3775f0ce65739d1148701`.
The audit identified nine cached computations with this change.

- `@beep/shared-domain#build`
- `@beep/shared-domain#check`
- `@beep/shared-domain#docgen`
- `@beep/shared-domain#lint`
- `@beep/shared-domain#lint:deprecated-apis`
- `@beep/shared-domain#lint:jsdoc`
- `@beep/shared-domain#lint:laws`
- `@beep/shared-domain#test`
- `@beep/shared-domain#test:property`

The same digest changes on the three uncached tasks
`@beep/shared-domain#coverage`, `@beep/shared-domain#lint:fix` and
`@beep/shared-domain#package-test-typecheck`. They remain uncached.
Existing commands, dependency edges, inputs, environment variables, outputs and
cache flags must stay identical to the integrated base.

## New computation

`@beep/shared-domain#doctest` runs `bun run beep:doctest`. Its generated
implementation is `BEEP_VITEST_DOCTEST=1 bunx vitest run`. The focused run
passed all 24 examples in five files. The task inherits the repository doctest
policy, which includes the package source, tests, manifest, configuration and
shared Vitest setup as inputs. It declares no output files. The setup imports
`@beep/glob/GlobPattern`, so the task needs `@beep/glob#transit` alongside
`@beep/utils#transit` and `^transit`.

The initial doctest-only review concerned the shared-domain package record.
The integrated-main review below also covers the root configuration source
records. The qualification scope, epoch and profile stay unchanged. This review
grants no cache qualification.


## Integrated main and root configuration sources

The reviewed main is `74e43a4a776307c498bb91984029407940c947c6`, after the
TEST-10 baseline update and the Turbo schema URL update. The request is limited
to `//` and `@beep/shared-domain`. No other subject needs a baseline change.
This is a pre-write review; neither subject file has been rewritten.

The pre-write audit reports 10 blocking findings: the nine existing cached
shared-domain computations listed above change their command-table digest, and
`@beep/shared-domain#doctest` is one unreviewed expansion. Its other 34 findings
are non-blocking root configuration-source drift. The 1,861 unassessed
computations include the new doctest; that inventory is not a qualification.
No additional package or root computation drift was reported.

Of the root baseline's 36 source records, exactly 34 have different raw bytes.
Each is a single `$schema` URL replacement from
`https://v2-11-14.turborepo.dev/schema.json` to
`https://v2-11-17.turborepo.dev/schema.json`. Replacing those exact bytes
reproduces each current file completely. Each current source is identical to
the reviewed main file. The two unchanged records are
`packages/tooling/test-kit/fc-runs/turbo.json` and
`packages/tooling/test-kit/test-runner/turbo.json`.

All 59 root node records must be retained, including 37 cached and 22 uncached
computations. Their command table still hashes to
`794ee120e513665cd2ad16079d96042dccba16c112fb9ef4447de4b69dccb58e`.
Root global configuration, node identities, commands, dependency edges, cache
flags, inputs, environment and outputs remain unchanged. Only the 34 raw source
digests and the review stamp belong to the root rewrite.

The existing shared-domain record retains all 12 computations and their existing
configuration and dependency edges; only its command-table digest changes.
The new doctest makes 13 nodes, 10 cached and three uncached. Repeated resolved
edges are retained rather than normalized away.

The three TEST-10 `@beep/glob#transit` declarations on `test`, `test:property`
and `doctest` remain exactly once each. The `goals-doctor`, `knowledge` and
`quality` fingerprint tasks each still include both `CiLaneId.ts` and `CiNix.ts`:
all six inputs are retained. The qualification ledger, policy-tools fingerprint
and actual Turbo configuration are identical to integrated main.

### Exact source digest inventory

| Root source record | Prior SHA-256 | Current SHA-256 |
| --- | --- | --- |
| `apps/beep-effect-web/turbo.json` | `e227695f7496f0e5b0df540b71f66d5e1a014fcd49f0ed31f69d6a8820e6ec2b` | `b8aa01e0c562dc08d5d3f8cc441da2acbe62a60024516c0553fa709e6f9f1346` |
| `apps/docket-intake/turbo.json` | `4f4a8f06f47e76ee035917dc73beef40e58daba59b1ec5670375a0f4e5afa81b` | `530dbfbbd45955a4bc7baed4ea76a887a1ff2a13089afa1fcf529d5a05a35155` |
| `apps/labs/api-docs/turbo.json` | `4f4a8f06f47e76ee035917dc73beef40e58daba59b1ec5670375a0f4e5afa81b` | `530dbfbbd45955a4bc7baed4ea76a887a1ff2a13089afa1fcf529d5a05a35155` |
| `apps/labs/ciops/turbo.json` | `55d7345a2ff2617987ccf2ebce36a77941982844c706d817aa9806e9735efa55` | `2ae924246617b78456e338d6ea8ac47e83356cbd9519c0aec1df422a9a1d21d5` |
| `apps/labs/lane-cockpit/turbo.json` | `4f4a8f06f47e76ee035917dc73beef40e58daba59b1ec5670375a0f4e5afa81b` | `530dbfbbd45955a4bc7baed4ea76a887a1ff2a13089afa1fcf529d5a05a35155` |
| `apps/labs/lejeune-bolt-workbench/turbo.json` | `e227695f7496f0e5b0df540b71f66d5e1a014fcd49f0ed31f69d6a8820e6ec2b` | `b8aa01e0c562dc08d5d3f8cc441da2acbe62a60024516c0553fa709e6f9f1346` |
| `apps/labs/semantica/turbo.json` | `c62bfce275b1f532c694e841939fef670be76adb892d58325f5138adabb197c9` | `5f2678c92c07a5a5846ecd85b3156d6cff89cb5b91b32092e637cdd6ba1c0bef` |
| `apps/labs/trustgraph-workbench/turbo.json` | `e227695f7496f0e5b0df540b71f66d5e1a014fcd49f0ed31f69d6a8820e6ec2b` | `b8aa01e0c562dc08d5d3f8cc441da2acbe62a60024516c0553fa709e6f9f1346` |
| `apps/oip-web/turbo.json` | `2626ac1e1820504450e145585e66f8faf6a62fb4729bc89a4075d701e79e22af` | `dcfcf4f39f9046c0a76b7bb04d766e71f300fb80d7b8195d9a7b51460d663920` |
| `apps/practice-claude-mod/turbo.json` | `4f4a8f06f47e76ee035917dc73beef40e58daba59b1ec5670375a0f4e5afa81b` | `530dbfbbd45955a4bc7baed4ea76a887a1ff2a13089afa1fcf529d5a05a35155` |
| `apps/practice-identify/turbo.json` | `4f4a8f06f47e76ee035917dc73beef40e58daba59b1ec5670375a0f4e5afa81b` | `530dbfbbd45955a4bc7baed4ea76a887a1ff2a13089afa1fcf529d5a05a35155` |
| `apps/practice-m365-contacts/turbo.json` | `4f4a8f06f47e76ee035917dc73beef40e58daba59b1ec5670375a0f4e5afa81b` | `530dbfbbd45955a4bc7baed4ea76a887a1ff2a13089afa1fcf529d5a05a35155` |
| `apps/practice-mail-tagging/turbo.json` | `4f4a8f06f47e76ee035917dc73beef40e58daba59b1ec5670375a0f4e5afa81b` | `530dbfbbd45955a4bc7baed4ea76a887a1ff2a13089afa1fcf529d5a05a35155` |
| `apps/practice-review-hub/turbo.json` | `4f4a8f06f47e76ee035917dc73beef40e58daba59b1ec5670375a0f4e5afa81b` | `530dbfbbd45955a4bc7baed4ea76a887a1ff2a13089afa1fcf529d5a05a35155` |
| `apps/practice-setup/turbo.json` | `4f4a8f06f47e76ee035917dc73beef40e58daba59b1ec5670375a0f4e5afa81b` | `530dbfbbd45955a4bc7baed4ea76a887a1ff2a13089afa1fcf529d5a05a35155` |
| `apps/professional-desktop/turbo.json` | `09f840b65b6a76a24c52eb62362abfce15e906270f63ebc2ae3d268e8ee085f2` | `2163e3a9d2e5b2823d9564787dcb7444b1f29450146c40cb243162dbb7c09cc7` |
| `apps/storybook/turbo.json` | `35de82f7d92ac49c2c7603bd034a71006289d8c5d0da9d56df60593a21c893af` | `0cfe40eac7c00e8cff7df913d6ee862e9f8413b9b57f83591deae0b8143ba355` |
| `apps/todox/turbo.json` | `28e92a14a100a85a5836bb0815b17cfccc03f7ac49acf7e5768198ce9a91bcc4` | `9a154cd0d356c302398e4852b83853e8bfe59763752218325983f2c1371c0859` |
| `packages/architecture-lab/server/turbo.json` | `8e39076672003bcff387075bb56e89bff20a92c3a2da0ddb977667ab5e1057fa` | `66678a7c68ee5168ed254d11e9af24de12d4ed5afd3444dd0286afa6b493af9b` |
| `packages/documents/server/turbo.json` | `8e39076672003bcff387075bb56e89bff20a92c3a2da0ddb977667ab5e1057fa` | `66678a7c68ee5168ed254d11e9af24de12d4ed5afd3444dd0286afa6b493af9b` |
| `packages/drivers/eyecite/turbo.json` | `84fdc4d212a2beaef2b60d38d333ad8b0e73b606d1448a7c494939ac599d8536` | `0319a71a1acd34bb3cb3b697b5712620e4a0d46319b465edad487919401bcecc` |
| `packages/epistemic/server/turbo.json` | `8e39076672003bcff387075bb56e89bff20a92c3a2da0ddb977667ab5e1057fa` | `66678a7c68ee5168ed254d11e9af24de12d4ed5afd3444dd0286afa6b493af9b` |
| `packages/execution-authority/server/turbo.json` | `74eb5ea0fab79ea9ae741acf2973e743d8e93d9afd5a4c16503adf0cfd77f647` | `5b7d7adea405c911851fdccec66973133b53db571fdb2a2ad1759f87f76f28c8` |
| `packages/foundation/modeling/github-reporting/turbo.json` | `169eaac03a620d00ecda4b137b7fce440c1aaba3100b572cebafa0235d201a66` | `44596a69bc8390bde5bfc793397b8079c3e9ca5c7f1b65d37fd3cbf8fd8c3ef3` |
| `packages/foundation/modeling/identity/turbo.json` | `cdc6f65aa80b9568df787062601a6e3f1b0ac5ece0c6499aa468c6489e100744` | `b5f5d194f1530136eb37f4f505ca456a9969c3b0c5441046f6df4ad7ca7b6180` |
| `packages/foundation/modeling/ontology/turbo.json` | `b304af70816c4707499bd6c39353226601dd4d0833a61269d0c55062e35ea603` | `38c8fed0f675056ce277f5e921fc306137e833387791efe1d5fa97efb3e1eeb3` |
| `packages/foundation/primitive/types/turbo.json` | `fba241aea2c5af98c1ff89b60427f6120c7454de87ff7b95f1063995ac9af5c7` | `decd3d4ec12367a185cb2ca13fb427070ba51293ffa64d3743d79f6012f17b9a` |
| `packages/law-practice/server/turbo.json` | `e83b0fb919ce827e3d41ebe8380580af454d738ab535a2ee954e6627526c4338` | `9e9b5d7572d08ef253ba62e30b47b2d39d5799b288ded6a52bc93869196056a8` |
| `packages/tooling/infra/ci-runners/turbo.json` | `7110092cd9dc99729b4a544a3ebbd0f4b7a47ef57b40a470fc5c66073840c225` | `960291bf38f9547ac00a9aade2201d98b2b47ec40ae1fac64e861d8168a8343a` |
| `packages/tooling/library/ai-sync/turbo.json` | `e004c43f16172ae05d681bde93c26cab59d1651f541b97802e55472e63f51bc1` | `5149b49dca58bb3e6952c084e50698d8d081d8c0c5430d140d95a8fc97870fae` |
| `packages/tooling/policy-pack/repo-configs/turbo.json` | `29aa2427bb0ff6d15f274450eaaf8557f0b0be8c41339788d8981fce2a51f76c` | `938e6e6df249e707465e8b4b4b017fd03e786932c3cad8dcbf96656daa0f7937` |
| `packages/tooling/tool/cli/turbo.json` | `063961c04acd08307881f7bb4bfeeb25c3ac8bd4e239ce1b28376fff238c52ca` | `cbf7b2849220ad7f627b47c0152bacb499ddf11017bf96afc5e388864022bd76` |
| `packages/workspace/server/turbo.json` | `8e39076672003bcff387075bb56e89bff20a92c3a2da0ddb977667ab5e1057fa` | `66678a7c68ee5168ed254d11e9af24de12d4ed5afd3444dd0286afa6b493af9b` |
| `turbo.json` | `0e9b44e3513f499134d6c8e74c83062c274ced6ca2e437e3a057ad2acead45d0` | `e6f7e28eb7d404b3d4a2fa1a342106453b99ada73b1dbb2476e93f1f30fee4cd` |

### Dry-run and request constraints

A locked Turbo 2.11.17 dry run of shared-domain doctest resolves 175 input files,
including the manifest, authority source, shared Vitest setup, cleanup and the
foundation utils sources. The command is `bun run beep:doctest`; its resolved
configuration is cacheable, has no outputs, and declares `^transit`,
`@beep/glob#transit` and `@beep/utils#transit`. Its environment list remains
`BEEP_VITEST_DOCTEST`, with `VITEST_MAX_WORKERS` passed through. The dry run
executes no task. The prior 13-story, 24-doctest and full-package results are
prior proof; this integration does not claim to rerun them.

Turbo normalizes physical input paths, for example
`../../foundation/modeling/utils/src/Array.ts` relative to shared-domain.
Membership is checked by resolving those captured paths to repository files;
the captured input map is not edited to satisfy a substring assumption.

The exact pre-write baseline bytes have these hashes:

| Subject | Previous SHA-256 |
| --- | --- |
| `//` | `829fc8e0fbf73edfe1463a17b2ccd9db2e5ae61beb6e020f96cbbcf5a0738c13` |
| `@beep/shared-domain` | `fff9bd3a20b6c9aa0b2f1b2b57e21ee8b7a75e769f486af76ef7a323fe54e0d6` |

The request must retain scope `[@beep/identity#lint, @beep/types#lint]`, profile
`local-linux-x64-bun1.4.5` and epoch `qualification-v3`. Using the installed Bun
and Turbo versions to collect evidence does not rename this historical profile
or qualify a new tuple. No activation, exception or qualification row is added.
The basis hash binds the exact bytes of this document. Independent review of
the scoped request and these inputs is required before canonical generation;
no hand edit of either baseline is authorized by this preparation.
