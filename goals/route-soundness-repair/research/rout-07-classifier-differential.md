# ROUT-07 classifier differential

Slice 10 replays 8,321 distinct pull-request heads in the ROUT-05 corpus captured through 2026-11-17. The frozen paths come from the corpus named in [the capture receipt](../../verification-route/research/corpus/RECEIPTS.json), SHA-256 `d8328a6dd060123c669c2f5c92f55146c37cdf0e0ee7f9e5666aca69858967e8`. For each distinct `pull_request` head SHA, the extraction used `git merge-base bee3e2051843d48cf02d0e5bd638b62664175bfe <head>` and `git diff --name-status --no-renames -z <merge-base> <head>`. Every head resolved locally.

The gzip fixture stores a sorted dictionary of 63,501 repo-relative paths and 4,385 distinct ordered name-status lists. Each list carries all its head SHAs. Grouping saves repeat classification without dropping a head from the results. Renames contribute both sides to the route and only the added side to the default staged-file selectors. The fixture SHA-256 is `ccc636f91e0d26c55476b0d9afdd5ef195016dbf9631d363a5c32c02b035ccad`.

| Surface | Input and verdict |
| --- | --- |
| Route classify and footprints | Live `pathAtomKind` and `routeLaneDecisions` over the path atoms. Unknown manifest inputs remain conservative. Shadow skips count as runs. |
| Change profile and lane relevance | Live `classifyChangeProfile` over the current canonical patterns. Hosted lane predicates combine relevance with the docs-only gate. |
| Docs Policy | The docs-only predicate used by the workflow's Docs Policy job. The existing docs-policy suite verifies the root-task obligations. |
| Heavy admission | Live same-repository PR admission without a label, and the independent per-lane skips. |
| Coverage | Live local affected planner and the current workspace coverage owners. Full and selected scopes both count as measurement. |
| Lint policy | Live planner with current policy seal and path-deletion facts. Full sweep is compared as a scope obligation. |
| Docgen | Live auto mode. Full and affected are both active. |
| Workflow greps | POSIX ERE matching on the inline Labs expression and the projected Codegen, Ecosystem, Nix and desktop IPC patterns. |
| Lefthook | Current Biome and JSDoc pre-commit globs on prospective staged paths. A disposable Lefthook 2.2.4 run confirmed the scalar pipe-delimited exclusion in Biome is one glob. |
| Test Plan | Live `plannedCiLanePartitions` for Test Unit and Test Integration and per-partition verdicts, using current task-bearing workspace owners and the unit coverage scope. The test pins the hosted job's two planner invocations and their docs-only guard. |

The projection holds policy at the checkout under test, so it measures how today's selectors disagree over identical inputs. It uses the current workspace to resolve historical paths. The path-rule projection omits manifest-field and commit-range atoms. Lint policy's content-based deprecation scan is outside the path projection. The partition projection supplies directly changed task packages and coverage owners. Turbo's shaped dry run also considers per-task inputs, lockfile dependencies and graph propagation. The corpus does not store that input for every Test Plan job, so the partition comparison cannot certify historical hosted partition recall.

The initial replay produced 65 distinct disagreement groups. Change Profile and same-repository heavy admission agreed on docs-only for all 8,321 heads. The hosted lane profile and the paired workflow greps also agreed on every path set.

Each admitted row records the lane or partition, the precise split of participating selectors, the count, a digest of its sorted head SHAs, and the first witness. A changed membership or verdict split makes the test fail until it is investigated. The admission reasons cover the semantics that explain those rows. The baseline is a drift guard for the projected selectors. PERIH-04, YEET-02, ROUT-01's residual and TURB-03 still need their consumer-specific task-input evidence and attributable-red replay before narrowing.

The differential runs in the Repo Sanity scan configuration introduced by #3636. It reads the current checkout's workflow, Lefthook config, workspace manifests and policy seal, so a package-local Turbo cache hit must not suppress it.

CoverageScope now derives fixture-owner names once per path lookup and reuses them across workspace owners. The previous inner-loop lookup made the corpus replay take several minutes. Selection rules and verdicts are preserved. The binary closure listing excludes CoverageScope and the test wiring, so this slice requires no CI binary pin.

The package-scoped Node run of the partition, goal-data coverage, lint-policy and heavy-admission suites passed 101 tests. The first full corpus replay failed against an empty admission list and produced the registered witness sets below.

The first hosted run exposed Effect diagnostics in the test harness and a Fallow complexity finding in the head comparison. The test uses Effect child-process and digest services and table-driven lane comparisons in the repair. The Effect-patched package test compiler and the file-scoped Fallow check passed locally after the change.

Heavy / Lint Policy required module-level decoders and Effect-based handling of a missing policy seal. A schema-derived path property now tests docs-gate agreement across generated mixtures of docs, packet, code and CI paths. The file-scoped policy checks recognize that coverage, and the historical witness sets remain identical.

## Admitted disagreement groups

```text
codegen: route runs / profile+workflow skips | 2040 | f57972de8ea350659bc6ad4c4b58dc2124ef6ea88b81896be83b298521b80769 | 00292192e288560d8d68ef0f2792faafe28fddc9
coverage: route runs / scope skips | 1209 | 82fa5201b6673ceab645ab4d4615e585c998d52f4ef561fb6475ceff89dd2d22 | 00cf70a2290b771e68714f16da5501cc253899d6
desktop-ipc: route runs / profile+workflow skips | 4866 | c06bdb9a580ba8b6d9bc0f5277e3b300ff8fb58acfb5f5df847f518f17ac9d25 | 00015677179f80b071500ab5ebc4be3c76374619
docgen: route runs / heavy+mode skips | 158 | cb9ca5b50708efd174df77d55adc2f267db3178bb57ac8b7b91bdb2493bdc145 | 00c2398a68b000742175c0846c589c68a115c446
docgen: route+mode runs / heavy skips | 91 | 9e9fa0851e4d6edc9071f3591e3e379db56c22d836888b3c868ba4d8235c5ca5 | 01504abeb2af3b7bcd3fde48f6e778a31fc8e22e
docs-policy: route runs / hosted skips | 7123 | efa891953e4aab47b0337b90dfafc60f59054b2da794d23b63c44d0e2c9620b1 | 00015677179f80b071500ab5ebc4be3c76374619
ecosystem: route runs / profile+workflow skips | 5919 | 3170d7d923d89cc99d4fedea7fac124a812e1f3a891c5cf26d29e5d981547294 | 0006572506f9fccb544c6b4552b9a106d06f9b2e
labs: route runs / workflow skips | 5650 | 61fb0a73c302ac5dbd8c59501807b6e57daf2fdabcd34a7f6531872af97fa666 | 00015677179f80b071500ab5ebc4be3c76374619
lint-policy: heavy runs / route+scope+jsdocHook skips | 5 | 759397cac0bb251491b169265234a50ffb508c4692658b4faeb3a0d1c066431e | 0bd9d700d2d93a03c91ba56c6cbd9f9425693f53
lint-policy: route runs / heavy+scope+jsdocHook skips | 55 | b1e28c600536d131a2cd8a1a42862a61fff5d7ea0f2d463fadcc65fc2f7127a9 | 01504abeb2af3b7bcd3fde48f6e778a31fc8e22e
lint-policy: route+heavy runs / scope+jsdocHook skips | 2621 | 6dc96bd5ece3d6b2809effd066360802077a32b08e7278e77ecd0637412cfd7f | 001e75f2d2b1c069c3fe9c9e95db3d3c046e69f6
lint-policy: route+heavy+jsdocHook runs / scope skips | 607 | b048f0952e08195b02c26163d64f30c85cac9546b726ddaf20a18c424c654c96 | 003f420437cacdc0a8e3b68889bec25df32992d4
lint-policy: route+heavy+scope runs / jsdocHook skips | 1413 | 6057b2b9a213374f7cda135cc3fea939a4dfa4459b2bd95cfadede6837c1a207 | 000df7cc77ac90c94cee99e2243ee99662c3845b
lint: route runs / biomeHook skips | 430 | d77eb9c4ec8b0c5412df7334279126ec75335840e7ec7be5f60e8a0752fdc853 | 011e87dea60a0fa959b03c0c2a7d80fcb302a5e7
nix: route runs / profile+workflow skips | 7581 | f274cf82792ee12b4f59813c4908a031aa372137981d345a41a4e9ea015b631f | 00015677179f80b071500ab5ebc4be3c76374619
sast: route runs / profile skips | 1569 | 9167df743fc718c8ab6f26898e497da1e0b614c79eb00c578eaed9caa30ae898 | 00c2398a68b000742175c0846c589c68a115c446
security: route runs / profile skips | 2005 | bf1cf876c9cfd8b853d51f98e6035e8e67e864f89eddddf46f2620c26fd50b14 | 00292192e288560d8d68ef0f2792faafe28fddc9
test-integration/int-rest: route runs / testPlan skips | 1193 | b2dad04e882247a073e24f336871a6fd6297754fc208318b924004e862288425 | 00cf70a2290b771e68714f16da5501cc253899d6
test-integration/int-rest: testPlan runs / route skips | 5 | 759397cac0bb251491b169265234a50ffb508c4692658b4faeb3a0d1c066431e | 0bd9d700d2d93a03c91ba56c6cbd9f9425693f53
test-integration/lps-int-10: route runs / testPlan skips | 7276 | b2156097058af414c6c448ce96b0f7c847532b94c059d24384287d6a6398789a | 00015677179f80b071500ab5ebc4be3c76374619
test-integration/lps-int-11: route runs / testPlan skips | 7276 | b2156097058af414c6c448ce96b0f7c847532b94c059d24384287d6a6398789a | 00015677179f80b071500ab5ebc4be3c76374619
test-integration/lps-int-12: route runs / testPlan skips | 7276 | b2156097058af414c6c448ce96b0f7c847532b94c059d24384287d6a6398789a | 00015677179f80b071500ab5ebc4be3c76374619
test-integration/lps-int-13: route runs / testPlan skips | 7276 | b2156097058af414c6c448ce96b0f7c847532b94c059d24384287d6a6398789a | 00015677179f80b071500ab5ebc4be3c76374619
test-integration/lps-int-14: route runs / testPlan skips | 7276 | b2156097058af414c6c448ce96b0f7c847532b94c059d24384287d6a6398789a | 00015677179f80b071500ab5ebc4be3c76374619
test-integration/lps-int-15: route runs / testPlan skips | 7276 | b2156097058af414c6c448ce96b0f7c847532b94c059d24384287d6a6398789a | 00015677179f80b071500ab5ebc4be3c76374619
test-integration/lps-int-16: route runs / testPlan skips | 7276 | b2156097058af414c6c448ce96b0f7c847532b94c059d24384287d6a6398789a | 00015677179f80b071500ab5ebc4be3c76374619
test-integration/lps-int-17: route runs / testPlan skips | 7276 | b2156097058af414c6c448ce96b0f7c847532b94c059d24384287d6a6398789a | 00015677179f80b071500ab5ebc4be3c76374619
test-integration/lps-int-18: route runs / testPlan skips | 7276 | b2156097058af414c6c448ce96b0f7c847532b94c059d24384287d6a6398789a | 00015677179f80b071500ab5ebc4be3c76374619
test-integration/lps-int-19: route runs / testPlan skips | 7276 | b2156097058af414c6c448ce96b0f7c847532b94c059d24384287d6a6398789a | 00015677179f80b071500ab5ebc4be3c76374619
test-integration/lps-int-1: route runs / testPlan skips | 7276 | b2156097058af414c6c448ce96b0f7c847532b94c059d24384287d6a6398789a | 00015677179f80b071500ab5ebc4be3c76374619
test-integration/lps-int-2: route runs / testPlan skips | 7276 | b2156097058af414c6c448ce96b0f7c847532b94c059d24384287d6a6398789a | 00015677179f80b071500ab5ebc4be3c76374619
test-integration/lps-int-3: route runs / testPlan skips | 7276 | b2156097058af414c6c448ce96b0f7c847532b94c059d24384287d6a6398789a | 00015677179f80b071500ab5ebc4be3c76374619
test-integration/lps-int-4: route runs / testPlan skips | 7276 | b2156097058af414c6c448ce96b0f7c847532b94c059d24384287d6a6398789a | 00015677179f80b071500ab5ebc4be3c76374619
test-integration/lps-int-5: route runs / testPlan skips | 7276 | b2156097058af414c6c448ce96b0f7c847532b94c059d24384287d6a6398789a | 00015677179f80b071500ab5ebc4be3c76374619
test-integration/lps-int-6: route runs / testPlan skips | 7276 | b2156097058af414c6c448ce96b0f7c847532b94c059d24384287d6a6398789a | 00015677179f80b071500ab5ebc4be3c76374619
test-integration/lps-int-7: route runs / testPlan skips | 7276 | b2156097058af414c6c448ce96b0f7c847532b94c059d24384287d6a6398789a | 00015677179f80b071500ab5ebc4be3c76374619
test-integration/lps-int-8: route runs / testPlan skips | 7276 | b2156097058af414c6c448ce96b0f7c847532b94c059d24384287d6a6398789a | 00015677179f80b071500ab5ebc4be3c76374619
test-integration/lps-int-9: route runs / testPlan skips | 7276 | b2156097058af414c6c448ce96b0f7c847532b94c059d24384287d6a6398789a | 00015677179f80b071500ab5ebc4be3c76374619
test-integration: route runs / testPlan skips | 1193 | b2dad04e882247a073e24f336871a6fd6297754fc208318b924004e862288425 | 00cf70a2290b771e68714f16da5501cc253899d6
test-integration: testPlan runs / route skips | 5 | 759397cac0bb251491b169265234a50ffb508c4692658b4faeb3a0d1c066431e | 0bd9d700d2d93a03c91ba56c6cbd9f9425693f53
test-unit/law-practice-1: route runs / testPlan skips | 3193 | df4be3fc7c8cda754a8297ab61782bb1395a3ef438b9744e15a8b05a40578150 | 0006572506f9fccb544c6b4552b9a106d06f9b2e
test-unit/law-practice-2: route runs / testPlan skips | 3193 | df4be3fc7c8cda754a8297ab61782bb1395a3ef438b9744e15a8b05a40578150 | 0006572506f9fccb544c6b4552b9a106d06f9b2e
test-unit/law-practice-3: route runs / testPlan skips | 3193 | df4be3fc7c8cda754a8297ab61782bb1395a3ef438b9744e15a8b05a40578150 | 0006572506f9fccb544c6b4552b9a106d06f9b2e
test-unit/law-practice-4: route runs / testPlan skips | 3193 | df4be3fc7c8cda754a8297ab61782bb1395a3ef438b9744e15a8b05a40578150 | 0006572506f9fccb544c6b4552b9a106d06f9b2e
test-unit/law-practice-5: route runs / testPlan skips | 3193 | df4be3fc7c8cda754a8297ab61782bb1395a3ef438b9744e15a8b05a40578150 | 0006572506f9fccb544c6b4552b9a106d06f9b2e
test-unit/law-practice-6: route runs / testPlan skips | 3193 | df4be3fc7c8cda754a8297ab61782bb1395a3ef438b9744e15a8b05a40578150 | 0006572506f9fccb544c6b4552b9a106d06f9b2e
test-unit/law-practice-7: route runs / testPlan skips | 3193 | df4be3fc7c8cda754a8297ab61782bb1395a3ef438b9744e15a8b05a40578150 | 0006572506f9fccb544c6b4552b9a106d06f9b2e
test-unit/law-practice-8: route runs / testPlan skips | 3193 | df4be3fc7c8cda754a8297ab61782bb1395a3ef438b9744e15a8b05a40578150 | 0006572506f9fccb544c6b4552b9a106d06f9b2e
test-unit/repo-cli-1: route runs / testPlan skips | 1481 | dc61e5867231034f53f87aadccb03af4e819440dffc12973a414d7f0e0145fe6 | 000df7cc77ac90c94cee99e2243ee99662c3845b
test-unit/repo-cli-2: route runs / testPlan skips | 1481 | dc61e5867231034f53f87aadccb03af4e819440dffc12973a414d7f0e0145fe6 | 000df7cc77ac90c94cee99e2243ee99662c3845b
test-unit/repo-cli-3: route runs / testPlan skips | 1481 | dc61e5867231034f53f87aadccb03af4e819440dffc12973a414d7f0e0145fe6 | 000df7cc77ac90c94cee99e2243ee99662c3845b
test-unit/repo-cli-4: route runs / testPlan skips | 1481 | dc61e5867231034f53f87aadccb03af4e819440dffc12973a414d7f0e0145fe6 | 000df7cc77ac90c94cee99e2243ee99662c3845b
test-unit/repo-cli-5: route runs / testPlan skips | 1481 | dc61e5867231034f53f87aadccb03af4e819440dffc12973a414d7f0e0145fe6 | 000df7cc77ac90c94cee99e2243ee99662c3845b
test-unit/repo-cli-6: route runs / testPlan skips | 1481 | dc61e5867231034f53f87aadccb03af4e819440dffc12973a414d7f0e0145fe6 | 000df7cc77ac90c94cee99e2243ee99662c3845b
test-unit/repo-cli-7: route runs / testPlan skips | 1481 | dc61e5867231034f53f87aadccb03af4e819440dffc12973a414d7f0e0145fe6 | 000df7cc77ac90c94cee99e2243ee99662c3845b
test-unit/repo-cli-8: route runs / testPlan skips | 1481 | dc61e5867231034f53f87aadccb03af4e819440dffc12973a414d7f0e0145fe6 | 000df7cc77ac90c94cee99e2243ee99662c3845b
test-unit/repo-cli-9: route runs / testPlan skips | 1481 | dc61e5867231034f53f87aadccb03af4e819440dffc12973a414d7f0e0145fe6 | 000df7cc77ac90c94cee99e2243ee99662c3845b
test-unit/unit-a: route runs / testPlan skips | 2886 | 3de006f6c5cdb710538995c5c29113cca33f5da09bbfefc114ff3e9ade1574ee | 0006572506f9fccb544c6b4552b9a106d06f9b2e
test-unit/unit-b: route runs / testPlan skips | 2757 | 50ca3f81372fe5f32f64d8eee1414714342c3ee82b0c31fb3ecf91c2a871bc68 | 0006572506f9fccb544c6b4552b9a106d06f9b2e
test-unit/unit-c: route runs / testPlan skips | 3145 | 2c64743d56406e0537051a3825b9cb24e349bddba29a7b277c05e219dfb17a18 | 0006572506f9fccb544c6b4552b9a106d06f9b2e
test-unit/unit-d: route runs / testPlan skips | 2718 | 695c3dd0bb4498f811f1da4693e03062f98eca537fbdbb99829c79a8c9fa2989 | 0006572506f9fccb544c6b4552b9a106d06f9b2e
test-unit/unit-e: route runs / testPlan skips | 2909 | e172ec8f316af0cef7a57589ac0b30aeca807f326cac33b295f74f58268be6aa | 0006572506f9fccb544c6b4552b9a106d06f9b2e
test-unit/unit-f: route runs / testPlan skips | 3330 | e2076d3bbc2f2ce3442029c7a6a1ee36ecbd983f098131ff7a69bfd59b5b2b49 | 0006572506f9fccb544c6b4552b9a106d06f9b2e
test-unit/unit-g: route runs / testPlan skips | 3093 | c52acfa4142756fa16978cfed0e19ada9da0f69c264521060bfc6c46b065dd33 | 0006572506f9fccb544c6b4552b9a106d06f9b2e
test-unit: route runs / testPlan skips | 1256 | ec44a318629d11d7d1ee2375852e95dfb76437449d3df9cf0997cd64454c673f | 00cf70a2290b771e68714f16da5501cc253899d6
```
