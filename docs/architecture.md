# How the practice software fits together

## From a message to a decision

[Practice service](../apps/practice-service/README.md) runs three independent loops.
Intake checks the model before reading mail, finds possible deadlines and can put
tentative entries on a calendar. The review hub serves the queue over MCP.
A daily notice tells the reviewer how many questions await an answer.
A failed loop must leave the others running.

Follow a change from the outside in.

1. The app reads settings, chooses live Layers and translates process failures to exit codes.
2. [Docket intake](../packages/law-practice/use-cases/src/DocketIntake/) runs the
   pipeline against ports. Put deadline decisions here or in domain values.
3. [Server adapters](../packages/law-practice/server/src/DocketIntake/) implement
   those ports. They own persistence and adapt driver failures to the port contract.
4. The app owns scheduling and status. It computes the practice day and notice
   time. The same pipeline can run with in-memory ports in a test.

The [graph server](../apps/practice-kg-mcp/README.md) answers read-only questions
over a portable bundle. Build the bundle separately and replace it as a unit.
PGlite holds the graph and DuckDB holds the catalog and full-text index.
The matter wall checks access before returning protected results. Without a
principal it denies access even if grants exist. Never add a write or approval
tool to this server without a new decision.

Matter lookup connects these paths. The
[port and answer types](../packages/law-practice/use-cases/src/PracticeKg.matter-lookup.ts)
describe what matched. A docket number alone can match several matters.
Keep ambiguity in the result. A matching reference alone grants no access.

The [outbox](../packages/drivers/m365-mcp/README.md) has separate authority.
Automated sending is disabled. The send tool checks the stored draft and
attachment bytes, then refuses even a match. A person sends from Outlook.

## What must survive an upgrade

| Owner | Stable surface |
| --- | --- |
| Practice service | File names, keys and formats of `state.json`, `journal.jsonl`, `state.lock`, `items.jsonl`, `verdicts.jsonl`, `answers.jsonl` and `notice-sent/` |
| Graph projections | Bundle keys, reference encodings, identifier brands and the exact bytes used to mint identifiers |
| Recovery runner | Sealed ledger field names, schema versions, hash rules, launch checks, their order and exit codes |
| Consumers of public APIs | Package export paths, error tags, tool names and wire encodings |

Keep old readers working. Convert a stored format on read when an evolution
needs it. Prove compatibility with fixtures from the previous format and
show that rollback can read what the new writer emits. Keep a golden vector
for each identity domain. A change to a preimage requires a new domain version.
Renaming a file must never silently rename an identity stored in a bundle.

A recovery launch can consume its only attempt even on refusal. Follow the
[recovery rules](../packages/tooling/tool/corpus-restore/README.md) and use
synthetic data. Keep bundles, mailbox contents and identifying data outside Git.

## Where code lives today

| Location | Responsibility |
| --- | --- |
| [Foundation](../packages/foundation/) | Product-independent types, schemas, capabilities and UI |
| [Drivers](../packages/drivers/) | SDKs, credentials, transport and technical failures |
| [Shared domain](../packages/shared/domain/) | Stable identifiers and values shared by business code |
| [Law domain](../packages/law-practice/domain/) | Pure values, invariants and rules |
| [Use cases](../packages/law-practice/use-cases/) | Operations, ports, messages and tool declarations |
| [Server](../packages/law-practice/server/) | Adapters, projections, file stores and tool implementations |
| [Apps](../apps/) | Runnable entry points, websites, settings and Layer composition |
| [Tooling](../packages/tooling/) | CLI, infrastructure, policy, code generation, test utilities and recovery |
| [Ledgers](../ledgers/) | Machine inputs and baselines |

Keep data next to its owner. A field used only to read a file belongs to the
adapter. A rule that must also hold when a test supplies the value belongs
on the domain schema. Expose only the values that a caller needs.

A driver translates vendor data once. A port speaks in the caller's terms.
An app provides the adapter to the port. For example, a change to an Exchange
response belongs in the Microsoft 365 driver. A change to the meaning of a
review verdict belongs in practice code.

## Dependency rules

Read the table from the importing package. Each row permits the listed
dependencies within the workspace, subject to narrower package rules.

| Importer | May use |
| --- | --- |
| Foundation | Foundation |
| Driver | Drivers and foundation |
| Shared domain | Pure foundation values |
| Law domain | Shared domain and pure foundation values |
| Use cases | Domain, shared domain and foundation |
| Server | Use cases, domain, shared domain, drivers and foundation |
| App | Runtime packages. Compose services from different contexts here |
| Tooling | Tooling, foundation and drivers through narrow adapters |
| Tests | Their package's dependencies, test utilities and drivers |

Tooling adapters keep vendor types out of CLI contracts. Tooling may never
import a law package or an app. Keep deployment programs distinct from app
runtime code. The deployment in `apps/oip-web` uses Alchemy. Its Next.js
configuration lives in the app. The graph app uses the bundle
builder and the drawing generator uses the code generation kit. These
exceptions give no other module permission to import tooling.

Check the boundaries in Fallow and the dependencies in workspace manifests.
Review Layer wiring separately. A valid import alone cannot prove that two
loops have independent lifetimes or that a service uses the intended credential.

## Business slice migration

Migrate the existing practice packages by responsibility. Matters owns
references, lookup and access. Intake owns messages, deadlines and notices.
Review owns questions, verdicts, locks and the queue. Preserve existing
readers and stored identifiers during the move.

Use `packages/<slice>/<layer>` and `@beep/<slice>-<layer>`. The following
rows describe dependencies between layers. Each package can use its own
modules, the shared kernel and permitted foundation code.

| Importer | Other layers it can use |
| --- | --- |
| Contract | None |
| Domain | Its own contract |
| Host | Its own domain and contract, foreign contracts and drivers |
| Local | Its own domain and contract, and drivers |
| Web | Its own domain, contract and local layer, UI and browser-safe driver entry points |

Intake describes a question in its own domain vocabulary. Its host translates
that request into the public Review contract. Importing the Review domain
directly would couple Intake to Review's model. The same boundary applies to
type imports. Applications compose hosts. Promote a value to the kernel only
when it has the same meaning across slices.

Choose the file ending by responsibility. Examples include the following.

| Area | Endings before `.ts` |
| --- | --- |
| Kernel | `rules`, `id`, `schema`, `port` |
| Contract | `value`, `id`, `payload`, `rejection`, `port`, `rules` |
| Domain | `command`, `event`, `aggregate`, `decision`, `rejection`, `value` |
| Host | `adapter`, `http`, `mcp`, `cli`, `config`, `host`, `table`, `test-layer` |
| App | `main`, `layer`, `config`, `data` |

The `beep/model-file-folder` lint rule holds the full list. It checks source
under `packages/<slice>/<layer>/src` for the five slice layers and refuses an
ending that the layer does not own. The shared kernel at `packages/shared/domain/src`
owns `id`, `schema`, `catalog`, `rules`, `context`, `middleware`, `port`, `service`,
`errors` and `vocab`. Keep identifiers in `values/`. Commands, events and
aggregates belong to the business slice that makes those decisions.

## Public names

Reserve `/ns/` for identity dereferencing and `/taxonomy` for discovery. Keep authenticated services on
subdomains. Construct IRIs with `@beep/identity`. Read the public origin from
`PublicOrigin` in `apps/beep-effect-web/src/PublicOrigin.schema.ts`, never
repeat its literal elsewhere and keep the module browser-safe.
The site's origin followed by `/ns/` must equal the identity authority. Never derive that authority from an
environment variable or import the app from identity.

Changing a reserved route requires a decision. The other reserved paths are
`/docs`, `/api`, `/llms.txt`, `/mcp`, `/goals`, `/explorations`, `/research`,
`/.well-known/*` and `/sitemap.xml`.

See the [standards](standards/README.md) for implementation and verification.
