# TEST-10 review of the shared Vitest setup dependency

Reviewed against `70e208c2dc8ef4db4bfa347c710d55e04e81f113`. The setup file imports
`@beep/glob/GlobPattern`. Every cacheable test family must include its
source closure even in packages without a direct dependency on that workspace.

## Reviewed inputs

Relative to this base, the only change to the root tasks is one dependency,
`@beep/glob#transit`, on each of `test`, `test:property` and `doctest`.
The `//` subject records the changed digest of `turbo.json`. Its global
configuration, task definitions and other source records stay unchanged.

| Input | SHA-256 |
| --- | --- |
| Prior baseline source | `01e9624796c7538bac2e654ca9a511ac04fdd9873ddaf7b3741b63683cea711c` |
| Base checkout | `252aff7e856b5e5fc23188d0c813ff8db072b444e3470ecb4e780f15844efbf2` |
| Proposed checkout | `0e9b44e3513f499134d6c8e74c83062c274ced6ca2e437e3a057ad2acead45d0` |

The prior source digest predates #3787. That change added `CiLaneId.ts` and
`CiNix.ts` to the `goals-doctor`, `knowledge` and `quality` fingerprint inputs
for `@beep/repo-cli`. All six entries remain in place. They account for the
entire difference between the earlier root configuration at `1133b4c043a`
and this base. The three setup edges account for the rest of the proposed
digest. No source record other than `turbo.json` changes. The 217 previous
shard digests still match the base.

The initial audit named 344 computations on 215 package subjects, with 215 unit,
85 property and 44 doctest entries. Each gains the same explicit
setup dependency. Existing graph paths are retained. For the 9 entries where
a direct dependency was already present through workspace expansion, the
new declaration makes the setup dependency independent of package imports.
The projection preserves its existing treatment of repeated edges.

The baseline writer also compares uncached tasks. Its first attempt stopped
before writing because the audit excludes `@beep/eyecite#test` from blocking
drift. This task inherits the root test dependencies but overrides the cache
flag and adds a frozen profile input. Both remain unchanged. The resolved
graph gains the same setup edge, and both dry runs confirm `cache: false`.
This is the only extra computation in a scan of all baseline shards.
The full inventory covers 345 computations across 216 packages and the
root source digest, for 217 reviewed subjects.

No command, manifest, cache flag, environment list, output, exception,
qualification, profile, epoch or qualification scope changes. The audit
reported 1,860 unassessed computations. This review grants no new qualification.

The original hash experiment already changed every cacheable family hash
when editing `GlobPattern.ts`. Only 74 entries per family reached the glob
transit task directly or indirectly. The proposed graph reaches it for all
217 unit, 218 property and 218 doctest entries, including non-executable
graph entries. Editing the root README changed no hash. The new invariant
checks reachability independently of broader workspace hashing.

## Exact package and computation inventory

| Subject | Computations adding the setup dependency |
| --- | --- |
| `@beep/acp` | `@beep/acp#test`, `@beep/acp#test:property` |
| `@beep/agent-memory-store` | `@beep/agent-memory-store#test` |
| `@beep/agents-client` | `@beep/agents-client#test`, `@beep/agents-client#test:property` |
| `@beep/agents-domain` | `@beep/agents-domain#test`, `@beep/agents-domain#test:property` |
| `@beep/agents-server` | `@beep/agents-server#test`, `@beep/agents-server#test:property` |
| `@beep/agents-tables` | `@beep/agents-tables#test` |
| `@beep/agents-use-cases` | `@beep/agents-use-cases#test`, `@beep/agents-use-cases#test:property` |
| `@beep/ai-provider-cli` | `@beep/ai-provider-cli#test`, `@beep/ai-provider-cli#test:property` |
| `@beep/ai-sync` | `@beep/ai-sync#test`, `@beep/ai-sync#test:property` |
| `@beep/alchemy-aws-extras` | `@beep/alchemy-aws-extras#test` |
| `@beep/alchemy-github-runners` | `@beep/alchemy-github-runners#test` |
| `@beep/alchemy-postgres` | `@beep/alchemy-postgres#test` |
| `@beep/alchemy-vercel` | `@beep/alchemy-vercel#test` |
| `@beep/annotation` | `@beep/annotation#doctest`, `@beep/annotation#test` |
| `@beep/anthropic` | `@beep/anthropic#test`, `@beep/anthropic#test:property` |
| `@beep/api-docs` | `@beep/api-docs#doctest`, `@beep/api-docs#test` |
| `@beep/api-transport` | `@beep/api-transport#doctest`, `@beep/api-transport#test`, `@beep/api-transport#test:property` |
| `@beep/architecture-lab-client` | `@beep/architecture-lab-client#test` |
| `@beep/architecture-lab-config` | `@beep/architecture-lab-config#test`, `@beep/architecture-lab-config#test:property` |
| `@beep/architecture-lab-domain` | `@beep/architecture-lab-domain#test`, `@beep/architecture-lab-domain#test:property` |
| `@beep/architecture-lab-proof` | `@beep/architecture-lab-proof#test`, `@beep/architecture-lab-proof#test:property` |
| `@beep/architecture-lab-server` | `@beep/architecture-lab-server#test`, `@beep/architecture-lab-server#test:property` |
| `@beep/architecture-lab-tables` | `@beep/architecture-lab-tables#test`, `@beep/architecture-lab-tables#test:property` |
| `@beep/architecture-lab-ui` | `@beep/architecture-lab-ui#test`, `@beep/architecture-lab-ui#test:property` |
| `@beep/architecture-lab-use-cases` | `@beep/architecture-lab-use-cases#test`, `@beep/architecture-lab-use-cases#test:property` |
| `@beep/beep-effect-web` | `@beep/beep-effect-web#test` |
| `@beep/box` | `@beep/box#test`, `@beep/box#test:property` |
| `@beep/box-provisioning` | `@beep/box-provisioning#test` |
| `@beep/brand` | `@beep/brand#test` |
| `@beep/chalk` | `@beep/chalk#doctest`, `@beep/chalk#test`, `@beep/chalk#test:property` |
| `@beep/ciops` | `@beep/ciops#doctest`, `@beep/ciops#test` |
| `@beep/cli-kit` | `@beep/cli-kit#test` |
| `@beep/codegen-kit` | `@beep/codegen-kit#test` |
| `@beep/colors` | `@beep/colors#doctest`, `@beep/colors#test`, `@beep/colors#test:property` |
| `@beep/commands` | `@beep/commands#test` |
| `@beep/config-file` | `@beep/config-file#test` |
| `@beep/contract-kit` | `@beep/contract-kit#test` |
| `@beep/cosmos` | `@beep/cosmos#test` |
| `@beep/csv` | `@beep/csv#doctest`, `@beep/csv#test` |
| `@beep/data` | `@beep/data#doctest`, `@beep/data#test` |
| `@beep/db-admin` | `@beep/db-admin#test`, `@beep/db-admin#test:property` |
| `@beep/discord` | `@beep/discord#test`, `@beep/discord#test:property` |
| `@beep/doc-text` | `@beep/doc-text#test`, `@beep/doc-text#test:property` |
| `@beep/dock` | `@beep/dock#doctest`, `@beep/dock#test` |
| `@beep/dock-react` | `@beep/dock-react#test` |
| `@beep/docket-intake` | `@beep/docket-intake#test` |
| `@beep/documents-domain` | `@beep/documents-domain#test` |
| `@beep/documents-server` | `@beep/documents-server#test` |
| `@beep/documents-tables` | `@beep/documents-tables#test`, `@beep/documents-tables#test:property` |
| `@beep/documents-use-cases` | `@beep/documents-use-cases#test` |
| `@beep/drizzle` | `@beep/drizzle#test`, `@beep/drizzle#test:property` |
| `@beep/duckdb` | `@beep/duckdb#test`, `@beep/duckdb#test:property` |
| `@beep/ecfr` | `@beep/ecfr#test`, `@beep/ecfr#test:property` |
| `@beep/editor` | `@beep/editor#doctest`, `@beep/editor#test`, `@beep/editor#test:property` |
| `@beep/effect-drizzle` | `@beep/effect-drizzle#test` |
| `@beep/epistemic-client` | `@beep/epistemic-client#test` |
| `@beep/epistemic-domain` | `@beep/epistemic-domain#doctest`, `@beep/epistemic-domain#test`, `@beep/epistemic-domain#test:property` |
| `@beep/epistemic-server` | `@beep/epistemic-server#test` |
| `@beep/epistemic-tables` | `@beep/epistemic-tables#test`, `@beep/epistemic-tables#test:property` |
| `@beep/epistemic-ui` | `@beep/epistemic-ui#test` |
| `@beep/epistemic-use-cases` | `@beep/epistemic-use-cases#doctest`, `@beep/epistemic-use-cases#test`, `@beep/epistemic-use-cases#test:property` |
| `@beep/epistemics` | `@beep/epistemics#test` |
| `@beep/execution-authority-config` | `@beep/execution-authority-config#test` |
| `@beep/execution-authority-domain` | `@beep/execution-authority-domain#test` |
| `@beep/execution-authority-server` | `@beep/execution-authority-server#test` |
| `@beep/execution-authority-tables` | `@beep/execution-authority-tables#test` |
| `@beep/execution-authority-use-cases` | `@beep/execution-authority-use-cases#test` |
| `@beep/exiftool` | `@beep/exiftool#test` |
| `@beep/eyecite` | `@beep/eyecite#test` (uncached) |
| `@beep/fc-runs` | `@beep/fc-runs#test` |
| `@beep/ffmpeg` | `@beep/ffmpeg#test`, `@beep/ffmpeg#test:property` |
| `@beep/file-processing` | `@beep/file-processing#doctest`, `@beep/file-processing#test`, `@beep/file-processing#test:property` |
| `@beep/firecrawl` | `@beep/firecrawl#test` |
| `@beep/freshbooks` | `@beep/freshbooks#test` |
| `@beep/gate-report` | `@beep/gate-report#test` |
| `@beep/git` | `@beep/git#doctest`, `@beep/git#test` |
| `@beep/github` | `@beep/github#test` |
| `@beep/github-actions` | `@beep/github-actions#test` |
| `@beep/github-commands` | `@beep/github-commands#test` |
| `@beep/github-references` | `@beep/github-references#test` |
| `@beep/github-reporting` | `@beep/github-reporting#test` |
| `@beep/glob` | `@beep/glob#test` |
| `@beep/gov-legal-mcp` | `@beep/gov-legal-mcp#test` |
| `@beep/govinfo` | `@beep/govinfo#test`, `@beep/govinfo#test:property` |
| `@beep/graph-3d` | `@beep/graph-3d#test` |
| `@beep/html` | `@beep/html#doctest`, `@beep/html#test`, `@beep/html#test:property` |
| `@beep/hubspot` | `@beep/hubspot#test`, `@beep/hubspot#test:property` |
| `@beep/identity` | `@beep/identity#doctest`, `@beep/identity#test`, `@beep/identity#test:property` |
| `@beep/infra-ci-runners` | `@beep/infra-ci-runners#test` |
| `@beep/infra-cost-controls` | `@beep/infra-cost-controls#test` |
| `@beep/infra-github` | `@beep/infra-github#test` |
| `@beep/infra-hosts` | `@beep/infra-hosts#test` |
| `@beep/infra-turbo-cache` | `@beep/infra-turbo-cache#test` |
| `@beep/jsonc` | `@beep/jsonc#doctest`, `@beep/jsonc#test` |
| `@beep/jsonl` | `@beep/jsonl#doctest`, `@beep/jsonl#test` |
| `@beep/lane-cockpit` | `@beep/lane-cockpit#test` |
| `@beep/langextract` | `@beep/langextract#doctest`, `@beep/langextract#test`, `@beep/langextract#test:property` |
| `@beep/law-practice-domain` | `@beep/law-practice-domain#doctest`, `@beep/law-practice-domain#test`, `@beep/law-practice-domain#test:property` |
| `@beep/law-practice-server` | `@beep/law-practice-server#doctest`, `@beep/law-practice-server#test` |
| `@beep/law-practice-tables` | `@beep/law-practice-tables#test` |
| `@beep/law-practice-use-cases` | `@beep/law-practice-use-cases#test`, `@beep/law-practice-use-cases#test:property` |
| `@beep/lejeune-bolt-workbench` | `@beep/lejeune-bolt-workbench#doctest`, `@beep/lejeune-bolt-workbench#test` |
| `@beep/lexical-schema` | `@beep/lexical-schema#doctest`, `@beep/lexical-schema#test`, `@beep/lexical-schema#test:property` |
| `@beep/libpff` | `@beep/libpff#test`, `@beep/libpff#test:property` |
| `@beep/lint-rules` | `@beep/lint-rules#test`, `@beep/lint-rules#test:property` |
| `@beep/lockfiles` | `@beep/lockfiles#test` |
| `@beep/m365` | `@beep/m365#test`, `@beep/m365#test:property` |
| `@beep/m365-mcp` | `@beep/m365-mcp#test`, `@beep/m365-mcp#test:property` |
| `@beep/managed-section` | `@beep/managed-section#test` |
| `@beep/markdown` | `@beep/markdown#doctest`, `@beep/markdown#test` |
| `@beep/mcp-kit` | `@beep/mcp-kit#doctest`, `@beep/mcp-kit#test`, `@beep/mcp-kit#test:property` |
| `@beep/mcpb-kit` | `@beep/mcpb-kit#test` |
| `@beep/md` | `@beep/md#doctest`, `@beep/md#test`, `@beep/md#test:property` |
| `@beep/memfs` | `@beep/memfs#test` |
| `@beep/n3` | `@beep/n3#test` |
| `@beep/nlp-mcp` | `@beep/nlp-mcp#test`, `@beep/nlp-mcp#test:property` |
| `@beep/nlp-processing` | `@beep/nlp-processing#doctest`, `@beep/nlp-processing#test`, `@beep/nlp-processing#test:property` |
| `@beep/npm-spec` | `@beep/npm-spec#test` |
| `@beep/obs` | `@beep/obs#test` |
| `@beep/observability` | `@beep/observability#doctest`, `@beep/observability#test`, `@beep/observability#test:property` |
| `@beep/occt` | `@beep/occt#test` |
| `@beep/oip-web` | `@beep/oip-web#test`, `@beep/oip-web#test:property` |
| `@beep/onepassword-cli` | `@beep/onepassword-cli#test`, `@beep/onepassword-cli#test:property` |
| `@beep/ontology` | `@beep/ontology#doctest`, `@beep/ontology#test`, `@beep/ontology#test:property` |
| `@beep/ontology-client` | `@beep/ontology-client#test` |
| `@beep/ontology-config` | `@beep/ontology-config#test` |
| `@beep/ontology-domain` | `@beep/ontology-domain#test` |
| `@beep/ontology-server` | `@beep/ontology-server#test`, `@beep/ontology-server#test:property` |
| `@beep/ontology-ui` | `@beep/ontology-ui#test` |
| `@beep/ontology-use-cases` | `@beep/ontology-use-cases#test`, `@beep/ontology-use-cases#test:property` |
| `@beep/openai` | `@beep/openai#test` |
| `@beep/openai-compat` | `@beep/openai-compat#test`, `@beep/openai-compat#test:property` |
| `@beep/openclaw` | `@beep/openclaw#test` |
| `@beep/oxigraph` | `@beep/oxigraph#test` |
| `@beep/pacer` | `@beep/pacer#test`, `@beep/pacer#test:property` |
| `@beep/package-json` | `@beep/package-json#test` |
| `@beep/palantiri` | `@beep/palantiri#test` |
| `@beep/pandoc-ast` | `@beep/pandoc-ast#doctest`, `@beep/pandoc-ast#test`, `@beep/pandoc-ast#test:property` |
| `@beep/party-domain` | `@beep/party-domain#test` |
| `@beep/party-server` | `@beep/party-server#test` |
| `@beep/party-use-cases` | `@beep/party-use-cases#test` |
| `@beep/pdf-tools` | `@beep/pdf-tools#test` |
| `@beep/pglite` | `@beep/pglite#test`, `@beep/pglite#test:property` |
| `@beep/phoenix` | `@beep/phoenix#test`, `@beep/phoenix#test:property` |
| `@beep/playwright` | `@beep/playwright#doctest`, `@beep/playwright#test` |
| `@beep/poppler` | `@beep/poppler#test` |
| `@beep/postgres` | `@beep/postgres#test`, `@beep/postgres#test:property` |
| `@beep/practice-claude-mod` | `@beep/practice-claude-mod#test` |
| `@beep/practice-gateway` | `@beep/practice-gateway#test` |
| `@beep/practice-identify` | `@beep/practice-identify#test` |
| `@beep/practice-kg-mcp` | `@beep/practice-kg-mcp#test` |
| `@beep/practice-m365-contacts` | `@beep/practice-m365-contacts#test` |
| `@beep/practice-mail-tagging` | `@beep/practice-mail-tagging#test` |
| `@beep/practice-review-hub` | `@beep/practice-review-hub#test` |
| `@beep/practice-setup` | `@beep/practice-setup#test` |
| `@beep/pretext` | `@beep/pretext#test` |
| `@beep/professional-desktop` | `@beep/professional-desktop#test`, `@beep/professional-desktop#test:property` |
| `@beep/public-site` | `@beep/public-site#doctest`, `@beep/public-site#test` |
| `@beep/qa-capture` | `@beep/qa-capture#test` |
| `@beep/rdf` | `@beep/rdf#doctest`, `@beep/rdf#test`, `@beep/rdf#test:property` |
| `@beep/rdf-canonize` | `@beep/rdf-canonize#test`, `@beep/rdf-canonize#test:property` |
| `@beep/repo-ai-metrics` | `@beep/repo-ai-metrics#test`, `@beep/repo-ai-metrics#test:property` |
| `@beep/repo-cli` | `@beep/repo-cli#doctest`, `@beep/repo-cli#test`, `@beep/repo-cli#test:property` |
| `@beep/repo-cli-kit` | `@beep/repo-cli-kit#test` |
| `@beep/repo-configs` | `@beep/repo-configs#test`, `@beep/repo-configs#test:property` |
| `@beep/repo-docgen` | `@beep/repo-docgen#test`, `@beep/repo-docgen#test:property` |
| `@beep/repo-gate-record` | `@beep/repo-gate-record#test` |
| `@beep/repo-gate-run` | `@beep/repo-gate-run#test` |
| `@beep/repo-gate-vitest` | `@beep/repo-gate-vitest#test` |
| `@beep/repo-tsconfig` | `@beep/repo-tsconfig#test` |
| `@beep/repo-utils` | `@beep/repo-utils#test`, `@beep/repo-utils#test:property` |
| `@beep/repo-workspaces` | `@beep/repo-workspaces#test` |
| `@beep/runpod` | `@beep/runpod#test`, `@beep/runpod#test:property` |
| `@beep/runtime-env` | `@beep/runtime-env#test` |
| `@beep/sanity` | `@beep/sanity#test`, `@beep/sanity#test:property` |
| `@beep/sbom` | `@beep/sbom#test` |
| `@beep/schema` | `@beep/schema#doctest`, `@beep/schema#test`, `@beep/schema#test:property` |
| `@beep/semantic-web` | `@beep/semantic-web#doctest`, `@beep/semantic-web#test`, `@beep/semantic-web#test:property` |
| `@beep/semantica` | `@beep/semantica#doctest`, `@beep/semantica#test` |
| `@beep/semver` | `@beep/semver#test` |
| `@beep/shacl` | `@beep/shacl#test` |
| `@beep/shared-domain` | `@beep/shared-domain#test`, `@beep/shared-domain#test:property` |
| `@beep/shared-tables` | `@beep/shared-tables#test` |
| `@beep/shared-use-cases` | `@beep/shared-use-cases#test` |
| `@beep/skill-contract` | `@beep/skill-contract#doctest`, `@beep/skill-contract#test` |
| `@beep/spdx` | `@beep/spdx#test` |
| `@beep/sqlite` | `@beep/sqlite#test` |
| `@beep/storybook` | `@beep/storybook#test` |
| `@beep/tailscale` | `@beep/tailscale#test` |
| `@beep/technical-drawing` | `@beep/technical-drawing#test` |
| `@beep/tesseract` | `@beep/tesseract#test` |
| `@beep/test-runner` | `@beep/test-runner#test` |
| `@beep/test-throw` | `@beep/test-throw#test` |
| `@beep/test-utils` | `@beep/test-utils#test`, `@beep/test-utils#test:property` |
| `@beep/text` | `@beep/text#doctest`, `@beep/text#test`, `@beep/text#test:property` |
| `@beep/tika` | `@beep/tika#test`, `@beep/tika#test:property` |
| `@beep/todox` | `@beep/todox#test` |
| `@beep/toml` | `@beep/toml#test` |
| `@beep/trustgraph-workbench` | `@beep/trustgraph-workbench#test` |
| `@beep/tsconfig` | `@beep/tsconfig#test` |
| `@beep/types` | `@beep/types#doctest`, `@beep/types#test` |
| `@beep/ui` | `@beep/ui#doctest`, `@beep/ui#test`, `@beep/ui#test:property` |
| `@beep/uspto` | `@beep/uspto#doctest`, `@beep/uspto#test`, `@beep/uspto#test:property` |
| `@beep/uspto-mcp` | `@beep/uspto-mcp#test`, `@beep/uspto-mcp#test:property` |
| `@beep/utils` | `@beep/utils#doctest`, `@beep/utils#test`, `@beep/utils#test:property` |
| `@beep/walker` | `@beep/walker#test` |
| `@beep/windows-secrets` | `@beep/windows-secrets#test` |
| `@beep/wink` | `@beep/wink#test`, `@beep/wink#test:property` |
| `@beep/workspace-domain` | `@beep/workspace-domain#test`, `@beep/workspace-domain#test:property` |
| `@beep/workspace-server` | `@beep/workspace-server#test`, `@beep/workspace-server#test:property` |
| `@beep/workspace-tables` | `@beep/workspace-tables#test`, `@beep/workspace-tables#test:property` |
| `@beep/workspace-use-cases` | `@beep/workspace-use-cases#test`, `@beep/workspace-use-cases#test:property` |
| `@beep/xdg` | `@beep/xdg#test` |
| `@beep/xlsx` | `@beep/xlsx#doctest`, `@beep/xlsx#test` |
| `@beep/xstate` | `@beep/xstate#test` |
| `@beep/yaml` | `@beep/yaml#test` |

## Existing direct edges

- `@beep/github-actions#test`
- `@beep/repo-cli#doctest`
- `@beep/repo-cli#test`
- `@beep/repo-cli#test:property`
- `@beep/repo-cli-kit#test`
- `@beep/repo-utils#test`
- `@beep/repo-utils#test:property`
- `@beep/repo-workspaces#test`
- `@beep/walker#test`
