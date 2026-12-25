# Decision Log

> Current setup reference (2026-11-06): Agent memory configuration follows
> [root agent guidance](../../AGENTS.md#agent-memory): durable files and repo
> docs, without a shared external memory service. The dated role assignments
> and deployment decisions below are retained as history. Framework principles
> and product-authority boundaries remain binding under the governing root guidance.

Dated decision log for the memory architecture standard. Records decisions as they are made so the team can trace the evolution of thinking.

---

## 2026-08-06: Operator Dev-Memory Role Passes to basic-memory + codegraph (Cognee Role Retirement)

**Context:** An external bake-off dated 2026-08-06 — twelve adversarial
code-level dossiers with `path:line` evidence, a practitioner sentiment
sweep, and live trials against this repository at `a1550127dc` (180
packages, 5,336 TypeScript files) — tested the durable dev-memory and
codebase-KG candidates against the standing keyless constraint and the
"shared across all four coding agents" requirement. Verdict memo:
the machine-local codebase-graph/memory bake-off dossier `BAKEOFF.md`, evidence under
`.../_research/bakeoff/`. Cognee failed the shared-store requirement
structurally: its MCP memory fragments are agent-scoped, its locks are
process-local and unsafe across concurrent agent processes, and it phones
home with a persistent id.

**Decision (role retirement, not boundary supersession):** Cognee's
always-on operator dev-memory role — assigned by the 2026-07-08 entry and
restated on 2026-07-25 and 2026-08-01 — passes to two tools. **basic-memory**
(AGPL-3.0, internal tooling only) is the durable cross-agent dev-memory:
one shared store outside the repo (machine-local), project `beep-shared`,
read and written by Claude Code, Codex CLI, Grok CLI, and Cursor.
**codegraph** (MIT) is the deterministic code knowledge graph, run as
`codegraph serve --mcp` with `DO_NOT_TRACK=1` and
`CODEGRAPH_NO_UPDATE_CHECK=1`. Both are keyless end to end. Cognee remains
installed and available for document-KG experiments and loses no other role;
its user-level configuration is not deleted. Graphiti stays retired per
2026-07-25 and does not return — its LLM-mandatory ingestion violates the
keyless rule structurally. Adoption detail, store conventions, wiring, and
the pilot review live in
[`07-shared-memory-adoption.md`](./07-shared-memory-adoption.md).

**Boundary (not superseded):** the 2026-08-01 operator/product authority
boundary is unchanged and remains binding. This entry moves operator memory
between operator-level tools only. Product tables stay the professional
runtime's sole authority and never become an operator-memory backend;
operator memory — now basic-memory rather than Cognee — never becomes
product authority.

**Consequences:**

- `06-agent-memory-operations.md` is amended: basic-memory (project
  `beep-shared`) is the durable dev-memory recall path, codegraph is the
  code-structure query path, and Cognee moves to "available for document-KG
  experiments, not the default". The 2026-07-08 role-update blockquote in
  `05-context-graph-capability-assessment.md` carries a supersession
  pointer.
- The repository `.mcp.json` gains its first memory servers (`basic-memory`,
  `codegraph`); the equivalent Codex, Grok, and Cursor registrations are
  machine-local operator configuration and are documented rather than
  tracked.
- No memory data is migrated; `beep-shared` starts empty. The store is
  local-only and carries a hard confidentiality rule against any
  pre-publication patent or OIP client material.
- The pilot is reviewed 2026-08-20 on cross-CLI recall, codegraph replacing
  grep-storms, and zero store corruption; the fallback on failure is Layer-1
  file memory alone.
- An Effect-native port (a proposed @beep/memory package) of basic-memory's
  store model plus Graphiti's temporal schema is recorded as medium-term intent, not
  scheduled work.
- Origin: goals/shared-memory-code-kg-wiring

## 2026-08-01: Drafting Episodes Are Product Records; Cognee May Project Them (Clarification)

**Context:** The legal-patent-kg-deepening campaign's /adhd
remove-assumption lens surfaced a challenge: a law-practice `DraftingEpisode`
ledger whose beep store is authoritative and whose Cognee memory is a
rebuildable lossy projection with recent-raw-episode fallback — read by the
campaign as demoting Cognee against the 2026-07-25 entry's "sole always-on
dev-memory incumbent" wording.

**Decision (clarification, not supersession):** Replayable drafting/derivation
episode ledgers are **product records** owned by the professional runtime's
product tables — repo-native, authoritative, append-only. Cognee's always-on
operator dev-memory role is unchanged. Cognee MAY additionally carry lossy,
disposable projections of committed product events for retrieval ergonomics,
rebuilt from the ledger at any time, and is never their authority. This is the
mirror image of the 2026-07-25 binding boundary: product tables never become an
operator-memory backend, and operator memory never becomes product authority —
projection traffic from product ledgers into Cognee crosses neither line.

**Consequences:**

- "Sole always-on dev-memory" describes operator recall, not product
  retrieval; future research passes should not read it as a product-retrieval
  monopoly.
- Product surfaces that adopt a Cognee projection must ship a
  rebuild-from-ledger path and a deterministic fallback (e.g. recent raw
  episode tails) so Cognee unavailability degrades reads, never truth.
- Origin: explorations/legal-patent-kg-deepening/DECISIONS.md
  (2026-08-01 reconciliation grill, episode-ledger entry).

## 2026-07-25: Bitemporal Port Landed — Graphiti Retirement Trigger Fires

> **Amended (2026-12-24):** the epistemic slice and its tables are deleted, so no
> package holds a bitemporal edge store. Graphiti stays retired, and the
> operator/product boundary below still binds.

**Context:** The 2026-07-08 entry below conditioned graphiti-memory's
decommissioning on the epistemic tables bitemporal port landing. That
milestone ships with goals/epistemic-bitemporal-edge-core: the epistemic
slice now owns the Postgres bitemporal claim/edge authority (immutable
`epistemic_edge_version` history with half-open `[valid_from, valid_to)` /
`[recorded_at, expired_at)` axes, durable `epistemic_claim_disposition`,
atomic close-and-insert supersession, canonical `asOf(validAt, knownAt)`
reads, and restart/migration proof), reimplementing the Graphiti temporal-edge
contract repo-natively under Apache-2.0 attribution.

**Decision:** The write-frozen operator-level Graphiti deployment is retired.
Its sole surviving differentiator (the bitemporal edge model) is now owned
repo-natively, so the read-available window closes: operators may remove the
`graphiti-memory` MCP server, proxy helpers, and hooks from their
configurations at leisure; no repo surface depends on them. Cognee remains the
sole always-on dev-memory incumbent per the 2026-07-08 entry, and Layer-1 file
memory remains the fallback.

**Boundary restated (binding):** product tables are the professional
runtime's authority and NEVER become an operator-memory backend. Retiring
Graphiti transfers no operator-memory traffic onto
the epistemic tables; operator memory stays in operator-level tooling
(Cognee + file memory), and the product authority stays product-only.

**Consequences:**

- The `mcp-graphiti-memory` skill's deprecation notice becomes a retirement
  notice; read workflows against the old deployment are no longer part of any
  documented procedure.
- Operator-level cleanup (MCP config, `graphiti:*` proxy scripts, hooks)
  follows the drafted-cleanup list in
  [00-recommendation](https://github.com/beep-effect/beep-effect/blob/0c57c1acf5087978eea91665af5abfd246961558/docs/agent-memory-infra/00-recommendation.md) § "Drafted cleanup".
- Queued epistemic lanes (`epistemic-contradiction-triage`,
  `epistemic-memory-retention-projections`) build on the landed core; none
  reopen the operator/product boundary.

---

## 2026-07-08: External Memory Stack — Donor Portfolio Confirmed; Cognee Is the Sole Dev-Memory Incumbent; Doctrine Phrasing Sharpened

**Context:** Six products (OriginTrail DKG, TrustGraph, Graphiti/Zep, Cognee,
Supermemory, Mem0) were evaluated at clone+docs depth across 12 codex research
lanes plus a GPT-5.5 Pro adversarial oracle lane; synthesis with per-claim
citations and spot-checks lives in
[agent-memory-infra](https://github.com/beep-effect/beep-effect/blob/0c57c1acf5087978eea91665af5abfd246961558/docs/agent-memory-infra/00-recommendation.md).
That run corrected several claims in this standard (see 03/05 supersession
annotations) and its drafted durable records were applied on 2026-07-11.

**Decision:**

- **(A) Product runtime:** no external memory service enters the product
  runtime's authority path or default deployment. Durable truth stays
  repo-native (claim + evidence + provenance + lifecycle in Postgres). The
  donor portfolio is ported behind `drivers/*`: Graphiti bitemporal edge
  contract, TrustGraph provenance/explainability shell, Cognee
  projection/rollback-ledger ergonomics, Mem0 ADD-only extraction discipline,
  plus Supermemory/OriginTrail minor donors.
- **(B) Dev-tooling memory:** Cognee (bounded: embedded/local or all-Postgres
  profile, never the full compose stack) is the sole always-on dev-memory
  incumbent. graphiti-memory is decommissioned only AFTER the
  epistemic tables bitemporal port lands; until then it is
  read-available but no longer written to. A 2–4 week recall bakeoff gate
  applies; the fallback on failure is Layer-1 file memory alone, not a return
  to Graphiti. File memory (CLAUDE.md / MEMORY.md) remains Layer 1.
- **(C) Doctrine phrasing:** deterministic-first survives adversarial review;
  the operative rule is sharpened to **"no uncited LLM output may cross the
  authority boundary"**, with explicit review states
  (`candidate` / `machine-extracted` / `human-reviewed` / `authoritative`) and
  four separately governed memory classes (authoritative facts+quoted sources /
  derived semantic graph / operational agent state / opinions+work product).

**Rationale:** All thirteen lanes converged on the authority boundary (every
candidate stores LLM-derived content without evidence spans or acceptance
lifecycle). The Role B reversal from Graphiti to Cognee rests on the
redundancy argument (Graphiti's sole decisive differentiator — its temporal
edge model — is exactly what the repo is porting natively), first-party
degradation history, operational direction of travel, and ontology alignment.

**Consequences:**

- 03/05 in this standard carry dated supersession annotations (FalkorDB is
  SSPLv1, not OSI open-source; Supermemory "nothing to take" refuted; Mem0
  upgraded to donor; Graphiti "bi-temporal" narrowed; Cognee/OriginTrail
  entries added to 05).
- `AGENTS.md`/`CLAUDE.md` name Cognee (bounded) as the durable dev-memory;
  Graphiti demoted to read-only donor pending the port milestone.
- Both memory servers are operator-level MCP config, not repo `.mcp.json`
  (which carries no memory server). The operator's config keeps
  graphiti-memory read-available until the port lands (write-freeze only);
  Cognee likewise runs from the operator's plugin/user settings.
- explorations/agent-memory-tiers-bitemporal-edges receives the research
  input for its open forks (Apache-2.0 Graphiti shapes only; Postgres-native
  reaffirmed; invalidate-don't-delete; review-state enum).

---

## 2026-06-17: Reframe — Code-Intelligence Was the Learning Vehicle; Product Is the IP-Law Flywheel

**Context:** The `atlas-synthesis` exploration (2026-06-17, formerly
`baseline-synthesis`) plus a git-history archaeology pass established that the
deterministic code-intelligence / repo-memory v0 body of work was a **learning
vehicle** -- the user grounding themselves in software to learn ontology/graph/memory
architecture -- and was **deliberately pruned** (spec corpus `309649ebcc` 2026-03-08;
repo-memory hosts, the clawhole app and the ai package, `78f5d3fb0e` 2026-04-07; last UI
residue `6c8bab5b25` 2026-04-27), with this standard crystallized *after* the prune.
Yet this README's Core Thesis + Imperative #1, `01-memory-layer-taxonomy.md`,
`02-thread-triage.md`, and the BeepGraph architecture document still framed code
intelligence as "the competitive edge / the diamond / Priority 1" in the present
tense. That drift would mislead future sessions into treating archived
code-intelligence work as a current priority.

**Decision:** This standard is a durable **theoretical framework**, not a
shipping-product roadmap. The deterministic-first, semantic-as-managed-cache, and
provenance-verification **principles remain binding**. The **code-intelligence
instantiation is superseded**: repo-memory v0 is archived; the live product is the
**solo IP-law firm flywheel** (goals/agentic-professional-runtime, prose-to-proof /
BeepGraph). The No-Escape Theorem and four-layer taxonomy now govern **law-domain**
memory. Annotate the stale passages as superseded; do not delete the theory or the
dated history.

**Rationale:** The principles are domain-independent and correct; only the "our
current moat is code intelligence" framing was time-bound to April 2026. Preserving the
analysis and dated history while adding a status-amendment banner + this entry keeps the
standard trustworthy on a cold read.

**Consequences:**

- README gains a status-amendment banner; Core Thesis + Imperatives #1/#3 reframed;
  `01-memory-layer-taxonomy.md` (L3, repo-memory, BeepGraph) and `02-thread-triage.md`
  (thread 1) annotated as superseded; the BeepGraph architecture document's L3 row relabeled
  "dev tooling, not a product moat."
- The `effect-capability-kg` exploration (the code-intelligence tooling track) is **parked**
  (since removed from the tree).
- goals/file-processing-capability status corrected `pending-implementation → active`
  (the capability + tika/libpff drivers are built; P1 underway). A broader
  goal-status-vocabulary normalization is a separate, **deferred** cleanup.
- The live residue (the since-retired @beep/repo-codegraph package, `EffectCapabilityKG.ts`) is retained as
  **narrow dev tooling**, not a product moat.
- The 2026-04-15 / 2026-05-12 entries below stand as dated history, unedited.

---

## 2026-05-12: Context Graph Capability Portfolio

**Context:** TrustGraph, Cognee, Graphiti/Zep, Microsoft GraphRAG, LangGraph,
Letta, mem0, LlamaIndex, Neo4j GenAI, FalkorDB, Mastra, GraphZep, and the local
TrustGraph TypeScript port were reassessed for features that could support
`ip-law-knowledge-graph`, `knowledge-workspace`,
`agentic-professional-runtime`, and the memory architecture standard. The user
clarified that "base implementation on" means feature and capability influence,
not adopting another project's runtime topology. Provenance core is the primary
selection axis, and ontology graph capability is required.

**Decision:** Adopt a capability portfolio:

1. Keep repo-native authority as the foundation: Effect services,
   schema-first claims, deterministic IDs, source spans, provenance records,
   replayable events, and rebuildable graph projections.
2. Use TrustGraph and the local TrustGraph TypeScript port as the primary
   provenance/context-graph references.
3. Use Cognee as the primary memory-control-plane and ontology-UX reference.
4. Use Graphiti/Zep and GraphZep as temporal/session-memory references.
5. Use Microsoft GraphRAG and LlamaIndex as corpus graph-derivation references.
6. Keep FalkorDB as the preferred graph projection engine.
7. Treat all LLM/embedding/GraphRAG output as candidate memory until it is
   linked to source evidence and accepted by the relevant product or policy
   boundary.

**Rationale:**

- The April 2026 memory standard remains correct that semantic memory systems
  are not durable truth foundations.
- The newer assessment still found valuable capabilities in external systems:
  TrustGraph's persistent source/retrieval traces, Cognee's DataPoint and
  ontology UX, Graphiti's validity windows and episode lineage, and
  GraphRAG-style corpus derivation.
- Choosing one external project would either import Python/service topology or
  overfit the repo to a semantic-memory architecture. A portfolio lets the repo
  port the useful parts into Effect-native boundaries.
- The professional-runtime and IP-law initiatives need provenance and ontology
  capabilities, but accepted legal/financial facts must remain evidence-backed
  and approval-gated.

**Consequences:**

- `05-context-graph-capability-assessment.md` becomes the current reference for
  context graph, ontology graph, and agent recall feature selection.
- External projects may be used as feature donors, references, or cache
  sidecars, but not as authoritative memory stores.
- Future implementation work must classify each feature as authority, candidate
  producer, semantic cache, graph projection, or agent UX before choosing a
  package home.
- Any runtime integration with a foreign service must go through repo-level
  `drivers/*` wrappers and must not own product semantics.

---

## 2026-04-15: Memory Architecture Standard Established

**Context:** After extensive exploration of agent memory systems -- including knowledge graphs (Graphiti, TrustGraph), SaaS solutions (Supermemory, Greptile, FalkorDB), research papers ("The Price of Meaning", arXiv:2603.27116), and multiple internal specs (expert-memory-big-picture, repo-codegraph-jsdoc, repo-expert-memory-local-first-v0) -- the project had accumulated too many open threads without clear prioritization. The "AI Knowledge Base" wave triggered by Andrej Karpathy's X post amplified the noise.

**Decision:** Establish a foundational memory architecture standard in `standards/memory-architecture/` that:

1. Codifies the mathematical constraints from the No-Escape Theorem as governing principles
2. Defines a four-layer memory taxonomy (long-term, short-term, procedural, relational) with concrete architectures per layer
3. Triages all open memory-related threads with clear go/no-go/pause verdicts
4. Assesses the external SaaS landscape with clear use/learn/ignore verdicts

**Rationale:**

- The No-Escape Theorem proves that semantic memory systems degrade at scale -- this is mathematical, not a bug. The project's deterministic-first approach (AST-derived code intelligence) is one of the few approaches that escapes this theorem entirely.
- The project's Graphiti deployment confirmed the theorem's predictions -- degrading effectiveness at scale.
- Too many open threads were diluting focus from the strongest asset (repo-memory v0).
- A standards document (not another spec) was needed to close doors, not open them.

**Consequences:**

- repo-memory v0 is confirmed as Priority 1. All other memory work is subordinate.
- Supermemory is dropped. Graphiti is demoted to bounded session memory.
- BeepGraph scope is narrowed to provenance/verification layers only.
- TrustGraph TS port is frozen as reference-only.
- Future memory architecture decisions must reference this standard and the No-Escape Theorem constraints.

---

## 2026-04-15: Deterministic-First as Core Competitive Advantage

**Context:** The repo-codegraph-jsdoc research compiled evidence from 29 papers showing that deterministic code graph approaches outperform semantic search for code intelligence (32.8% improvement from RepoGraph, 36.36% pass@1 from KG-CodeGen).

**Decision:** Deterministic code intelligence (AST + type-checker + JSDoc, certainty layers 1.0 and 0.85-0.95) is the project's primary competitive advantage and must be prioritized over semantic/LLM-inferred approaches.

**Rationale:** The No-Escape Theorem proves that AST-derived facts operate outside the theorem class -- they use exact symbolic records, not semantic proximity. This means deterministic code intelligence will never degrade at scale, while every semantic approach will. This is not a preference -- it is a mathematical guarantee.

**Consequences:**

- repo-memory v0's deterministic query classes are the highest-value deliverable.
- LLM-inferred knowledge (Layer 3 certainty 0.6-0.85) is supplementary, not foundational.
- Any future memory feature must first ask: "Can this be answered deterministically?" If yes, it belongs in the deterministic layer, not the semantic layer.

---

## 2026-04-15: Semantic Memory = Managed Cache, Not Source of Truth

**Context:** User experience with Graphiti confirmed the No-Escape Theorem's predictions -- semantic memory degrades as it scales. The X community's "LLM Knowledge Base" wave is building systems the paper proves will degrade.

**Decision:** All semantic memory layers (Graphiti, embeddings, LLM-inferred knowledge) are treated as managed caches with bounded lifetimes, not as sources of truth.

**Rationale:** The paper's key finding: compression via clustering (2,500 clusters) achieved b=0.163 with 92.8% accuracy -- the best Pareto point. Interference management (consolidation, pruning, temporal windowing) is required, not optional. The OpenClaw Dreaming pipeline's three-phase consolidation model is the most thoughtful approach in the landscape.

**Consequences:**

- Graphiti may only be used for session-scoped memory with temporal bounds.
- A consolidation pipeline (inspired by OpenClaw Dreaming) is required before expanding semantic memory scope.
- Provenance verification (from TrustGraph/BeepGraph) is required for any semantic fact promoted to durable storage.
- No semantic memory system is deployed without monitoring for competitor density and retrieval degradation.

---

_Future decisions should be appended above this line in the same format._

## 2026-08-29: basic-memory + codegraph Removed Entirely (File Memory Is the Memory Layer)

**Context:** A multi-day workstation investigation (Codex census 2026-08-29,
seven research lanes) established that per-session stdio MCP frontends for
basic-memory and codegraph were the dominant process-amplification source on
the operator workstation: 32 + 32 live-owned frontends (~8.1 GiB PSS) under a
single ChatGPT-embedded Codex app-server, respawned roughly once per
conversation from the tracked repository `.mcp.json` with no reaping path.
The 2026-08-27 global config nuke could not stop it because the tracked
`.mcp.json`, project `enabledMcpjsonServers`, a global Codex prompt-hook, and
Cursor-compat import in Grok all kept the definitions alive.

**Decision (operator, 2026-08-29):** basic-memory and codegraph are removed
entirely — server definitions, bootstrap script, doctrine references, skills,
stores (archived first), per-checkout `.codegraph/` indexes, and binaries.
**File memory (each agent's `CLAUDE.md` / `MEMORY.md` plus repo docs) is the
memory layer.** No successor Layer-2 memory system is designated; any future
one starts as a fresh exploration with its own decision here first.

**Mechanics:** the setup-agent-memory bootstrap script is retired; its
still-required Effect reference-checkout half survives as
`bun run beep refs provision`.
The `.codegraph/` gitignore entry is retained defensively while stale
machine-local indexes exist. This supersedes the 2026-08-06 role assignment
above and the operational detail in `07-shared-memory-adoption.md`, which is
retained as history, not instruction.

---

## 2026-09-08: Graft Wired as the Deterministic Code-Graph Cache (Claude Code, Codex, Grok)

**Context:** The 2026-08-29 entry removed basic-memory and codegraph and ruled
that any successor "starts as a fresh exploration with its own decision here
first." On 2026-09-08 the operator asked for Graft (`@nanonets/graft`, MIT,
0.16.0) to be installed and wired into Claude Code, Codex, and Grok. Graft is
a structural code graph, not a memory system: `graft build` runs tree-sitter
over the tracked tree with no model and no key, writes one markdown wiring
card per source file plus a per-symbol call graph into a git-ignored cache
directory, and every query re-syncs that graph against the working tree
before answering. The 2026-04-15 "Deterministic-First" entry already names
this class of AST-derived facts (certainty 1.0) as the layer that escapes the
No-Escape Theorem.

**Decision (operator, 2026-09-08):** Graft is the sanctioned code-structure
query path for coding agents in this repository. It is a local, regenerable
cache like `node_modules` — each checkout runs `graft build`, or the agent
hooks do — and it is **not** a memory layer. File memory remains the memory
layer exactly as the 2026-08-29 entry states. The LLM "deep" tier
(`graft build --deep`: concept nodes and per-symbol summaries) is not
enabled; nothing wired here calls a model or needs a key.

**Mechanics:** `graft init --agents claude agents grok` wrote the tracked
wiring: the Claude Code skill, hook and statusline shims, hook and allowlist
blocks in `.claude/settings.json`, the `graft` server in `.mcp.json`, the
fenced Graft section in `AGENTS.md`, the Grok skill and MCP config under
`.grok/`, `opencode.json`, and `.ignore` (which re-admits the git-ignored
cards to ripgrep). It also wrote machine-local Codex wiring outside the repo
(a `[mcp_servers.graft]` entry and a hooks file under the Codex home). The
generated shims, skill files, and Grok/OpenCode config are graft-owned and
rewritten on upgrade, so they are excluded from Biome, ESLint, Knip, and
Fallow rather than hand-formatted or refactored; the git-ignored card tree
is excluded from typos because `.ignore` re-admits it to ignore-aware tools. Two of graft's settings values were corrected after review:
Claude Code hook `timeout` is in seconds (graft writes milliseconds, so its
values were divided by 1000), and its `npx graft` / `graft-dev` /
`node dist/cli.js` allowlist entries were dropped (`npx graft` would resolve
the unrelated unscoped npm package; the other two are for developing graft
itself). Only the read-only query subcommands are allowed (`graft ask`,
`grep`, `skeleton`, `callers`, `map`, `blast`, `check`, and `build`);
`graft init`, `uninstall`, and `upgrade` rewrite tracked agent configuration
and keep their permission prompt. A re-run of `graft init` restores the
upstream values, so re-apply both corrections after any upgrade; the
`@beep/ai-sync` repo safety policy pins the exact allow domain and fails the
check lane if the broad `Bash(graft:*)` grant comes back.

**Prerequisite on every machine:** the `graft` executable must be on the PATH
of the agent process, because the MCP registrations launch the bare command.
Install it with `npm install -g @nanonets/graft` (0.16.0 is the version this
wiring was generated and tested with). On this workstation the global install
lives under the interactive shell's nvm prefix, so a user-local `bin` symlink
exposes it to desktop-launched sessions. The repo-owned shims resolve the
installation behind that executable on the agent's absolute PATH entries. On
Unix, the canonical executable, metadata, entry module, and their ancestors
must be owned by the current effective user or root and protected against
group/world writes (root-owned sticky directories are allowed). The package
identity and expected entry layout must match. Windows npm shims are checked
through the system PowerShell `Get-Acl` API: numeric owner and access-rule SIDs
must establish current-user or system control without untrusted mutation rights.
Missing or inconclusive ACL evidence leaves the hooks inactive. No initializing-user
path, project fallback, or version ranking participates in selection. Regeneration
must preserve these loaders; their regression tests live in the CLI package.

**Boundaries and watch items:**

- The 2026-08-29 failure shape was per-conversation stdio MCP frontends with
  no reaping path. Graft's MCP server has the same launch shape: one
  `graft mcp` process per session that requests it. In Claude Code the server
  is gated by the project MCP approval list; in Codex it is registered
  machine-wide. If frontends accumulate, remove the `graft` server entries by
  hand from `.mcp.json`, `.grok/config.toml`, `opencode.json`, and the Codex
  config (`graft init --no-mcp` only skips registration for non-Claude hosts
  and never removes an entry; `graft uninstall` is the full inverse of
  `graft init`) and keep the CLI-and-skill path, which is the primary
  integration.
- Anonymous usage telemetry is on by default (buckets and fixed labels only,
  per its published contract); `graft telemetry disable` or `DO_NOT_TRACK=1`
  turns it off.
- Review after four weeks of use: does the graph replace grep-storms in
  practice, and do the hooks' per-prompt injections earn their tokens? If
  not, `graft uninstall` is the inverse of `graft init`.

---

## 2026-09-09: Graft Posture Hardened After Adversarial Review

**Context:** Two independent adversarial reviews (a Codex lane and a Grok
lane) of the 2026-09-08 wiring converged on the same defects, and one was
observed live: Graft's session upkeep rewrites this repository's tracked
wiring whenever the wiring stamp in its git-ignored cache is missing or
names another version, which is every fresh checkout and every upgrade.
Its default rewrite options also touch the machine-wide Codex config. Two
sibling checkouts already carried that drift. The per-prompt hook was capped
at a four-second child by a millisecond/second mismatch inside graft, the
per-tool-call savings hook spawned a node process on every Read, Grep, Glob,
and Bash, the `subagentStatusLine` entry did not speak the documented
protocol, and `Bash(graft build:*)` also approved `--deep`.

**Decision (operator, 2026-09-09):** the CLI plus skill is the integration.

- The repo-owned loader writes the wiring stamp for the running version
  before any Graft entry point runs, so upkeep is a no-op by construction.
- No Graft MCP server anywhere: removed from `.mcp.json`, the Grok and
  OpenCode configs (files deleted), and the machine-wide Codex config; the
  Codex hooks were removed with it. Codex keeps the `AGENTS.md` section and
  the CLI. Grok keeps its skill file.
- Claude Code keeps SessionStart, post-edit, and Stop hooks and the
  statusline. The UserPromptSubmit and tool-savings hooks and the
  `subagentStatusLine` entry are gone.
- Grants: the seven query subcommands plus the exact `graft build`. Denied
  outright: `graft init`, `graft uninstall`, `graft upgrade`. The ai-sync
  policy pins both domains.
- `.rgignore` keeps the cards out of ordinary ripgrep; graft's `.ignore` stays
  tracked so builds do not churn it.
- Biome and ESLint now lint the repo-owned loader; only the two generated
  shims and the skill files stay excluded.
- Telemetry is disabled on the workstation. The install is pinned under the
  user-local prefix, off the nvm tree, with the synthesis checkpoint patch
  re-applied; the previous entry's "nothing wired here calls a model" is
  superseded: the meaning tier is built operator-side through the local proxy.

**Watch items carried forward:** graft's `-j` does not reach the concept
pass (fixed at eight workers); the prompt-hook unit bug and the missing
synthesis checkpoint belong upstream; re-check the stamp guard against any
new graft version before upgrading.

### 2026-10-14 — Documentation lint routing during the TS7 exit

The docs lint lane now uses repo-owned oxlint JS plugins. Earlier references to ESLint as
a graft-wiring linter describe their recorded state. ESLint remains for deprecated-API
checks until that lane merges; its eventual removal is a separate follow-up.

### 2026-10-15 — TS7 exit B2: ESLint removal

Both documentation and deprecated-API lanes now use oxlint (PRs #1791 and #1753).
The ESLint config, parser and plugins are removed by goals/eslint-removal;
governance helpers moved to `@beep/repo-configs/laws/*` and `internal/laws/*`.
Earlier entries retain their historical tool names.

---

## 2026-10-28: Graft Retired From Every Repo Surface

**Context:** A controlled on/off A/B the same day (54 headless Opus 5.5 runs
over 9 read-only navigation tasks, two matched worktrees) found no correctness,
cost, or token difference with graft wired in, and wall time 27% higher
(p=0.016). The agent chose `graft` in only 13 of 27 runs and preferred `rg` for
blast-radius, caller, and exhaustive searches. The nightly deep refresh spent
about three hours of Opus 5.5 per night for that result.

**Decision (operator, 2026-10-28):** Retire graft completely. This supersedes
the 2026-09-08 and 2026-09-09 entries, which stay as history. Removed: the
graft CLI command and its deep refresh unit, the graft patch kit, the Claude hooks, status line, helpers and permission
grants, the `graft` skill (Claude, Codex, Grok), the `AGENTS.md` section, the
`graft.deep` model-routing role, the graft context in schema-inventory lane
prompts, and every ignore, lint, Turbo, and IDE entry for the `graft/` cache.
`beep refs refresh` is now pull-only: it fast-forwards clean members and builds
no index, so it needs no model provider. Code navigation uses `rg` and the
editor; Effect API questions read the `.repos/effect` checkout directly.

**Reversal:** revert the retirement PR, reinstall `@nanonets/graft`, and run
`graft build`. Machine-local residue (the installed
`beep-graft-deep-refresh` units, `$HOME/.config/beep-graft/env`, `graft/`
caches in clones and reference members) is cleaned outside the repo.

## 2026-11-09: The Agent Memory Store Is a Fact Log With Projections; No CRDT on Agent Write Paths

**Context:** The 2026-08-29 entry removed the external memory plane and
required any successor to start as a fresh exploration with its own decision
here first. That exploration ran machine-locally on 2026-11-06..08: three
deep-research reports (ChatGPT 6 Pro, Opus 5.5 xhigh, Grok 4.7 xhigh) over
the agent-memory packet, reconciled and then tested by nine pre-registered
spikes in a throwaway repository on the operator workstation (the
machine-local `memory-spikes` repository; scoreboard
`2026-11-08-SCOREBOARD.md` in the agent-memory knowledge folder's research
directory) against real corpora: this repository's `goals/**` history, the operator's
Claude auto-memory notes and twenty session transcripts. The measurements
that decide this entry:

- Raw-slice Markdown projection held byte identity in 5168/5168 replays and
  read 0/2618 concurrent insertions as deletions (S1).
- Per-node compare-and-set with three-way merge held every contested node
  (70/70) with zero silent loss over 100 adversarial runs; the Loro CRDT arm
  mashed 48/70 of the same nodes, and its shallow snapshots drop provenance
  by design (S14, S15). Real two-sided merges were 2/70 in this repository's
  own history.
- Prevalence counts in retrieval rank or gate cost 53 and 62 points of
  update adoption at N=8, and 65% of nodes with count ≥2 lost half their
  count once reads were excluded (S9). Exact-hash deduplication removed 73%
  of duplicates with 1.8% false suppression (S10).
- A separate relevance stage added nothing over cross-encoder plus
  admissibility gate; the gate with a typed identity lookup closed the
  renamed-claim stratum from 10/57 to 0/57 (S7).
- The paper's ~120-competitor attention cliff was question truncation at
  4096 tokens; there is no cliff to 1000 competitors at ~41k tokens (S5).

**Decision (operator, grilled 2026-11-09):**

1. **The agent memory store's sole authority is a set-union log of
   immutable node events.** Markdown memory files, any CRDT document and
   every index (full-text, vector, cross-encoder cache) are projections,
   rebuildable from the log. In `01-memory-layer-taxonomy.md` the log is
   Layer 2's exact episodic records, the indexes are its prunable
   projections, and the memory-note files are the Layer 1 projection. This
   refines the 2026-04-15 "Semantic Memory = Managed Cache" entry (the log
   is the source, the indexes are the cache) and keeps the 2026-08-29 entry:
   file memory remains the memory layer each agent reads; the store projects
   to it.
2. **No CRDT merge on agent write paths.** Agent edits to memory files are
   captured as operations against the exported base and admitted
   store-side: per-node compare-and-set, three-way merge on disjoint nodes,
   contested nodes held with both texts, clean operations landing while a
   node waits. Zero silent loss is the bar; a bounded held rate (about 9%
   on the upper-bound trace, S14b) is the budget; 95% automatic merge is not
   a reachable target for free text and is not the bar. A CRDT, if used at
   all, serves human editing and is sequenced through the durable replica.
   Agent writes reach Layer 1 only through this admission; curation is
   operator review of the log and of held conflicts, not pre-approval.
3. **Prevalence is an observation log, never a ranking or gating
   feature.** Reads, writes, restatements and updates are recorded as typed
   events. Retrieval rank and the admissibility gate never read counts.
   Consolidation and promotion may read distinct-lineage counts from the
   log, never naive occurrence counts.

**Not decided here** (goal-packet acceptance criteria, changeable on
evidence): retrieval order (BM25-leaning fusion, cross-encoder, typed-finding
gate), near-duplicate policy, symbol-liveness semantics (SCIP identity, span
hash as re-verify), node granularity and identity tiers. Node identity: the
store mints its own NodeId at admission; span anchoring in the Markdown
projection is expressed as the occurrence preimage of the
`text-knowledge-stack-rebuild` packet (source identity, unit, range, quote)
so the two schemes do not diverge, and the packet adopts `@beep/text` once
that rename lands. The build is a new goal packet whose P0 adopts the
scoreboard as research and decides the package home by specific-home-first;
it is operator agent-memory, keyless and local, reusing the epistemic and
ontology kernels where they fit.

**Reversal:** the log is append-only and every projection is rebuildable, so
reversal is deleting the projector and archiving the log; the memory files
stay as they are. The spikes record the measurements that would have to
change first.

## 2026-12-24: The Agent Memory Store Is Retired (File Memory Stays the Memory Layer)

**Context:** The store decided on 2026-11-09 was built as a tooling package
with a kb command group in the repo CLI. No tracked hook, skill or harness
setting calls it: each agent still keeps its own plain files.

**Decision (operator, 2026-12-24):** Delete the store and its command group
(decision D11 of the great-deletion goal). File memory is the memory layer:
each agent's own durable files plus repo docs. This supersedes the 2026-11-09
entry, which stays as history. Its measurements stay valid as evidence for a
later design. Any successor starts as a fresh exploration with its own decision
here first, as the 2026-08-29 entry requires.

**Reversal:** restore the package and the command group from the parent of the
commit that deleted them. The memory files of the agents are not changed.
