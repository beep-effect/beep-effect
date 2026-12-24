/**
 * Pure bootstrap plan compiler and the `beep goals bootstrap --plan` command.
 *
 * **Details**
 *
 * Workstream E phase 0: `--plan` is not a flag on a mutating command — it is
 * the only mode this command has. No function in this module calls a mutating
 * `FileSystem` member; the compiler hashes through Effect `Crypto` from a
 * decoded `BootstrapInput` and the observed slug set to a content-addressed
 * `MaterializationPlan`, golden-tested before any writer exists.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { failWithReportedExit } from "@beep/repo-cli-kit/cli/ExitCodeError";
import * as A from "effect/Array";
import * as Console from "effect/Console";
import * as Command from "effect/cli/Command";
import * as Flag from "effect/cli/Flag";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import { dual, identity, pipe } from "effect/Function";
import * as O from "effect/Option";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import {
  BootstrapInput,
  GoalSlug,
  MaterializationPlan,
  PhaseArchetype,
  PlanConflict,
  PlanEntry,
  PlanPreservation,
} from "./Bootstrap.schemas.ts";
import { GOAL_DECISION_TARGETS, renderGoalDecisionBlock } from "./Decisions.projection.ts";
import { GoalPlanInputError, GoalPlanOperationalError } from "./Goals.errors.ts";
import { GOAL_HANDOFF_CLAUSE, isCapabilitySlug } from "./Goals.schemas.ts";
import { listExplorationPacketFiles, listGoalPackets } from "./Inventory.ts";
import { materializeExpectFlag, materializeWriteFlag, requireOneMode, writeReviewedPlan } from "./Materialize.ts";
import { canonicalJsonText, canonicalJsonTextPretty, sha256Hex } from "./PacketCore/PacketDigest.ts";
import type * as Digest from "effect/crypto/Digest";
import type * as PlatformError from "effect/PlatformError";
import type { ExplorationPacketFile, PlanMode, PlanOwnership, ValidationRequirement } from "./Bootstrap.schemas.ts";
import type { CapabilitySlug } from "./Goals.schemas.ts";

const encodePrettyJson = S.encodeUnknownResult(S.fromJsonString(S.Unknown, { space: 2 }));

const decodeGoalSlug = S.decodeEffect(GoalSlug);
const encodeUnknownMaterializationPlan = S.encodeUnknownEffect(MaterializationPlan);

const COMPLETION_GATE_STATEMENT =
  "Not achieved until this goal's final PR, driven to mergeable via /yeet (bun run beep yeet: repair -> publish -> final-check -> ready -> monitor), merges and goals completion refresh verifies it from hosted facts.";

const STOP_CONDITIONS: ReadonlyArray<string> = [
  "Required source files are missing or materially contradictory.",
  "Any spend: purchases, paid services, quota top-ups or plan changes need the operator.",
  "The same blocker repeats after reasonable investigation.",
];

type ArchetypePhase = {
  readonly id: string;
  readonly name: string;
  readonly planGoal: string;
  readonly planExit: string;
};

const YEET_PHASE: Omit<ArchetypePhase, "id"> = {
  name: "Yeet: PR to mergeable",
  planGoal:
    "Publish through yeet and drive the PR to mergeable: required checks green, review comments answered and resolved.",
  planExit: "`mergeStateStatus` is `CLEAN`; zero unresolved review threads.",
};

const CLOSE_PHASE: Omit<ArchetypePhase, "id"> = {
  name: "Close",
  planGoal: "Write the closeout reflection and flip packet state.",
  planExit: "Packet status and evidence are updated; a closeout reflection exists.",
};

const STANDARD_DELIVERY_PHASES: ReadonlyArray<ArchetypePhase> = [
  {
    id: "P0",
    name: "Research",
    planGoal: "Inspect source hierarchy and confirm scope.",
    planExit: "Required facts and blockers are recorded.",
  },
  {
    id: "P1",
    name: "Implement",
    planGoal: "Make the smallest changes that satisfy `SPEC.md`.",
    planExit: "Acceptance criteria are met.",
  },
  {
    id: "P2",
    name: "Verify",
    planGoal: "Run required checks and capture evidence.",
    planExit: "Verification is green or blockers are documented.",
  },
  { id: "P3", ...YEET_PHASE },
  { id: "P4", ...CLOSE_PHASE },
];

const REPORT_FIRST_PHASES: ReadonlyArray<ArchetypePhase> = [
  {
    id: "P0",
    name: "Read-only report",
    planGoal: "Ship the phase-0 read-only report command.",
    planExit: "The report and a false-positive sample land for eyeball review.",
  },
  {
    id: "P1",
    name: "FP eyeball",
    planGoal: "Review the report's false-positive rate before any writer exists.",
    planExit: "The eyeball verdict is recorded and the mutation gate is decided.",
  },
  {
    id: "P2",
    name: "Gated mutation",
    planGoal: "Implement the mutation pass behind the reviewed gate.",
    planExit: "Acceptance criteria are met.",
  },
  { id: "P3", ...YEET_PHASE },
  { id: "P4", ...CLOSE_PHASE },
];

/**
 * Expands one phase archetype into its ordered stable-ID phases.
 *
 * **Example** (Expand the standard archetype)
 *
 * ```ts
 * import { archetypePhases } from "@beep/repo-cli/commands/Goals/Bootstrap"
 *
 * console.log(archetypePhases("standard-delivery").length) // 5
 * ```
 *
 * @param archetype - The archetype to expand.
 * @returns Ordered phase descriptors with stable `P0..Pn` ids.
 * @category mapping
 * @since 0.0.0
 */
export const archetypePhases = (archetype: PhaseArchetype): ReadonlyArray<ArchetypePhase> =>
  PhaseArchetype.is["standard-delivery"](archetype) ? STANDARD_DELIVERY_PHASES : REPORT_FIRST_PHASES;

const renderPrettyJson = (value: unknown): string => `${Result.getOrThrowWith(encodePrettyJson(value), identity)}\n`;

const manifestPayload = Effect.fnUntraced(function* (input: BootstrapInput) {
  const packetPath = `goals/${input.slug}`;
  const phases = A.map(archetypePhases(input.archetype), (phase) => ({
    id: phase.id,
    name: phase.name,
    status: "pending",
  }));
  const provenanceFields = pipe(
    O.fromUndefinedOr(input.provenanceExploration),
    O.map((exploration) => ({ provenance: { exploration: `explorations/${exploration}`, graduated: input.today } })),
    O.getOrElse(() => ({}))
  );
  const packetId = `goal-packet/v1:${yield* sha256Hex(`${input.slug}\n${input.today}`)}`;
  const document = {
    schemaVersion: "initiative-manifest/v2",
    initiative: {
      id: input.slug,
      packetId,
      title: input.title,
      status: input.status,
      created: input.today,
      updated: input.today,
      packetAnchorDocument: "SPEC.md",
    },
    packetPath,
    lifecycle: input.status,
    mission: input.mission,
    executionCapable: input.executionCapable,
    reflectionRequired: input.reflectionRequired,
    ...provenanceFields,
    completionGate: {
      operator: "yeet",
      requiresPullRequest: true,
      requiresMergeable: true,
      statement: COMPLETION_GATE_STATEMENT,
      grandfathered: false,
    },
    currentSourceOfTruth: [
      "AGENTS.md",
      "CLAUDE.md",
      `${packetPath}/README.md`,
      `${packetPath}/SPEC.md`,
      `${packetPath}/PLAN.md`,
      `${packetPath}/GOAL.md`,
      `${packetPath}/research/SOURCES.md`,
    ],
    researchReports: ["research/SOURCES.md"],
    agentLaunchers: [
      {
        kind: "codex-goal",
        path: "GOAL.md",
        targetChars: 3500,
        maxChars: 4000,
        command: `/goal follow the instructions in ${packetPath}/GOAL.md${GOAL_HANDOFF_CLAUSE}`,
      },
    ],
    provides: input.provides,
    requires: input.requires,
    phases,
    verificationCommands: [
      `test "$(wc -m < ${packetPath}/GOAL.md)" -le 4000`,
      `jq . ${packetPath}/ops/manifest.json`,
      `rg -n "${input.slug}|GOAL.md|agentLaunchers|packetAnchorDocument" ${packetPath}`,
      `git diff --check -- ${packetPath}`,
      "bun run beep lint reflection-artifacts",
    ],
    stopConditions: STOP_CONDITIONS,
  };
  return renderPrettyJson(document);
});

const readmePayload = (input: BootstrapInput): string => {
  const firstPhase = A.head(archetypePhases(input.archetype));
  const currentPhase = O.match(firstPhase, {
    onNone: () => "Not started.",
    onSome: (phase) => `${phase.id} ${phase.name} — not started.`,
  });
  return `# ${input.title}

## Status

Lifecycle: \`${input.status}\`

Source: [\`ops/manifest.json\`](./ops/manifest.json)

## Mission

${input.mission}

## Launch

Use this command for execution-capable sessions:

\`\`\`text
/goal follow the instructions in goals/${input.slug}/GOAL.md${GOAL_HANDOFF_CLAUSE}
\`\`\`

\`GOAL.md\` is the compact launcher. \`SPEC.md\` remains the normative contract.

## Read This First

1. [\`GOAL.md\`](./GOAL.md) - compact \`/goal\` launcher.
2. [\`SPEC.md\`](./SPEC.md) - normative source of truth.
3. [\`PLAN.md\`](./PLAN.md) - active execution plan.
4. [\`ops/manifest.json\`](./ops/manifest.json) - machine-readable routing.
5. [\`research/\`](./research/) - supporting research, if present.
6. [\`history/\`](./history/) - evidence and closeouts, if present.

## Current Phase

${currentPhase}

## Latest Evidence

Not started.

## Notes

<Record high-signal constraints or resume notes that do not belong in the
normative spec.>
`;
};

const goalMdPayload = (input: BootstrapInput): string => `# GOAL: ${input.title}

Repo root: the current working directory — the \`beep-effect\` checkout you are
running in. Do not assume an absolute path; several checkouts exist. All paths
below are repo-relative.

Outcome: ${input.mission}

This is a compact \`/goal\` launcher. Treat the packet files as the detailed
contract:

- \`goals/${input.slug}/README.md\`
- \`goals/${input.slug}/SPEC.md\`
- \`goals/${input.slug}/PLAN.md\`
- \`goals/${input.slug}/ops/manifest.json\`

Read those first, then read \`AGENTS.md\`, \`CLAUDE.md\`, and any governing
standards named by \`SPEC.md\`. Higher-priority repo standards outrank packet
prose when they conflict.

Scope:

- In: <paths, packages, docs, workflows, or artifacts this goal may change>.
- Out: <non-goals and areas not to touch>.

Workflow:

1. Inspect referenced files and current repo state.
2. Make the smallest change that satisfies \`SPEC.md\`.
3. Preserve unrelated user/worktree changes.
4. Keep decisions tied to evidence from files, tests, docs, or command output.
5. Update packet evidence/status if the implementation changes readiness.
6. At the Close phase, write a closeout reflection to
   \`history/reflections/<YYYY-MM-DD>-<agent>.md\` via the \`/reflect\` skill;
   \`bun run beep lint reflection-artifacts\` must pass.

Acceptance:

- [ ] \`SPEC.md\` acceptance criteria are satisfied.
- [ ] Required verification commands pass, or unrelated failures are reproduced
      and recorded separately.
- [ ] No unrelated refactors or formatting churn.

Verification:

\`\`\`sh
test "$(wc -m < goals/${input.slug}/GOAL.md)" -le 4000
jq . goals/${input.slug}/ops/manifest.json
git diff --check -- goals/${input.slug}
\`\`\`

Decide changes to public API, schema, data migration, auth, infra, security
behavior, dependencies, lockfiles, generated files, or destructive state
yourself when the goal needs them: record each as a decision file (\`bun run beep goals decisions add\`) with
its reason and how to reverse it, then continue. Land the reversal path for an
irreversible change (a tested down-migration, a backup of deleted state) before
the change merges. Escalate only what AGENTS.md "Autonomy" lists.

The final PR carries the reflection and writes \`closeout\` naming itself. Done
only when this passes and \`goals completion refresh --slug ${input.slug}\` prints
verified, when this passes under an operator ruling in \`decisions/\`, or when an
operator blocker is reported with evidence:
\`git show origin/main:goals/${input.slug}/ops/manifest.json | jq -e '.closeout.status == .initiative.status'\`
`;

const specPayload = (input: BootstrapInput): string => `# ${input.title} Spec

## Objective

${input.mission}

## Non-Goals

- <Out-of-scope behavior, package, workflow, migration, or policy.>

## Source Hierarchy

1. User objective or issue that created this packet.
2. \`AGENTS.md\`, \`CLAUDE.md\`, and required skills.
3. Governing architecture/package standards.
4. This \`SPEC.md\`.
5. \`PLAN.md\`.
6. \`GOAL.md\`.
7. Supporting \`research/\`, \`ops/\`, and \`history/\` files.

Higher sources outrank lower sources when they conflict.

## Target Surfaces

- <Package, app, docs, workflow, or artifact this goal may change.>

## Constraints

- <Hard requirement, boundary rule, compatibility concern, or quality bar.>

## Acceptance Criteria

- [ ] <Observable result that proves the goal is complete.>
- [ ] No unrelated refactors or formatting churn.

## Verification Matrix

| Check | Command or evidence | Required result |
| --- | --- | --- |
| Packet launcher size | \`test "$(wc -m < goals/${input.slug}/GOAL.md)" -le 4000\` | Passes |
| Manifest JSON | \`jq . goals/${input.slug}/ops/manifest.json\` | Passes |
| Whitespace | \`git diff --check -- goals/${input.slug}\` | Passes |

## Stop Conditions

- Required source files are missing or materially contradictory.
- Any spend: purchases, paid services, quota top-ups or plan changes need the
  operator.
- The same blocker repeats after reasonable investigation.

Scope growth, destructive side effects and policy calls are not stops: decide
them and record each as a decision file.

## Decision log

Record each decision as its own file under \`decisions/\` (\`bun run beep goals
decisions add ${input.slug} --title "..." --reversal "..."\`); the block below is
generated from that directory and never edited by hand.

${renderGoalDecisionBlock(input.slug, GOAL_DECISION_TARGETS[0]!, [])}

## Exception Ledger

| Exception | Scope | Owner | Rationale | Removal condition |
| --- | --- | --- | --- | --- |
| None | N/A | N/A | N/A | N/A |
`;

const planPayload = (input: BootstrapInput): string => {
  const rows = A.map(
    archetypePhases(input.archetype),
    (phase) => `| ${phase.id} ${phase.name} | pending | ${phase.planGoal} | ${phase.planExit} |`
  );
  return `# ${input.title} Plan

## Status

Status: \`pending\`

## Phases

| Phase | Status | Goal | Exit criteria |
| --- | --- | --- | --- |
${A.join(rows, "\n")}

## Closeout Checklist

Before marking the packet closed:

1. Write a closeout reflection via the \`/reflect\` skill to
   \`history/reflections/<YYYY-MM-DD>-<agent>.md\`. Its YAML frontmatter must
   validate against \`ReflectionFrontmatter\`.
2. Run \`bun run beep lint reflection-artifacts\`.
3. Update \`README.md\` (status, latest evidence) and \`ops/manifest.json\` phase
   statuses. Once the final PR is open, run
   \`bun run beep goals set-status ${input.slug} completed-retained\`: it writes
   \`closeout\` naming that PR with the matching \`initiative.status\`, and the
   commit ships in the final PR. After the merge,
   \`bun run beep goals completion refresh --slug ${input.slug}\` must print verified;
   name any red required check in a committed decision file
   (\`redAttribution\`).
4. Once it prints verified, open a last pull request: move each durable decision
   to the owning package's \`decisions/\`, then delete \`goals/${input.slug}/\` and the
   exploration it came from. Git history keeps both. Steps:
   [\`goals/README.md\`](../README.md#deletion).

## Execution Notes

- Preserve unrelated worktree changes.
- Keep \`SPEC.md\` normative and update it only when the contract changes.
- Keep this plan current; put old run outputs under \`history/\`.
- Status checkpoints are \`kind: checkpoint\` files under \`decisions/\`
  (\`bun run beep goals decisions add ${input.slug} --kind checkpoint ...\`),
  rendered into the Checkpoints block at the end of this plan.

## Verification Commands

\`\`\`sh
test "$(wc -m < goals/${input.slug}/GOAL.md)" -le 4000
jq . goals/${input.slug}/ops/manifest.json
rg -n "${input.slug}|GOAL.md|agentLaunchers|packetAnchorDocument" goals/${input.slug}
git diff --check -- goals/${input.slug}
\`\`\`

## Checkpoints

${renderGoalDecisionBlock(input.slug, GOAL_DECISION_TARGETS[1]!, [])}
`;
};

const sourcesPayload = (input: BootstrapInput): string => {
  const provenanceLines =
    input.provenanceExploration === undefined
      ? `- **Source exploration:** none — this goal was authored directly; build the
  corpus during the first research phase.`
      : `- **Source exploration:** \`explorations/${input.provenanceExploration}\` — primary ledger:
  \`explorations/${input.provenanceExploration}/research/SOURCES.md\`.`;
  const crossLinkLines = pipe(
    O.fromUndefinedOr(input.provenanceExploration),
    O.filter(() => A.isReadonlyArrayNonEmpty(input.provenanceFiles)),
    O.match({
      onNone: () => "",
      onSome: (exploration) => `
- Source exploration packet: ${pipe(
        input.provenanceFiles,
        A.map((file) => `\`explorations/${exploration}/${file}\``),
        A.join(",\n  ")
      )}.
- Write each backticked path in this file from the repo root. A Markdown link
  target resolves from this file's directory instead, so point it three levels
  up to the repo root first; never copy a relative link out of the
  exploration's ledger unchanged.
`,
    })
  );
  return `# ${input.title} — Sources & Provenance

${provenanceLines}

## 1. Mined source corpus

| Source | Title | Upstream (repo) | Location (\`file:line\`) | Theme | Disposition |
|--------|-------|-----------------|------------------------|-------|-------------|

## 2. Upstream repositories & licenses

| Repo | License | Port discipline | What we take |
|------|---------|-----------------|--------------|

## 3. External research sources

## 4. In-repo capability references

## 5. Cross-links & provenance
${crossLinkLines}`;
};

/**
 * One plain plan row assembled before schema-class wrapping.
 *
 * **Details**
 *
 * The compilers hash the plain-value projection of a plan (the encoded row
 * shape) before wrapping rows in schema classes, so the content address never
 * depends on class construction details. The alias is derived from
 * {@link PlanEntry}'s encoded side, so it cannot drift from the schema.
 *
 * @category models
 * @since 0.0.0
 */
export type PlanRow = typeof PlanEntry.Encoded;

const createRow = (
  path: string,
  ownership: PlanOwnership,
  reason: string,
  payload: string
): Effect.Effect<PlanRow, PlatformError.PlatformError, Digest.Digest> =>
  Effect.map(sha256Hex(payload), (payloadDigest) => ({
    path,
    action: "create",
    ownership,
    reason,
    payload,
    payloadDigest,
  }));

const BOOTSTRAP_VALIDATIONS: ReadonlyArray<ValidationRequirement> = [
  "manifest-decodes",
  "doctor-clean",
  "index-regenerates",
  "readme-lifecycle-line",
  "goal-md-within-budget",
];

/**
 * Plain preservation row assembled before schema-class wrapping.
 *
 * **Details**
 *
 * Derived from {@link PlanPreservation}'s encoded side, so it cannot drift
 * from the schema.
 *
 * @category models
 * @since 0.0.0
 */
export type PreservationRow = typeof PlanPreservation.Encoded;

/**
 * Plain conflict row assembled before schema-class wrapping.
 *
 * **Details**
 *
 * Derived from {@link PlanConflict}'s encoded side, so it cannot drift from
 * the schema.
 *
 * @category models
 * @since 0.0.0
 */
export type ConflictRow = typeof PlanConflict.Encoded;

/**
 * Seals plain plan fields into a content-addressed {@link MaterializationPlan}.
 *
 * **Details**
 *
 * The plan id is the SHA-256 of the compact canonical JSON of every field
 * except the id itself, computed over the plain-value projection the compilers
 * assemble before wrapping rows in schema classes. Both compilers share this
 * one sealing path so bootstrap and adoption plans are addressed identically.
 *
 * **Example** (Build the seal effect for an empty conflicted plan)
 *
 * ```ts
 * import { sealMaterializationPlan } from "@beep/repo-cli/commands/Goals/Bootstrap"
 * import * as Effect from "effect/Effect"
 *
 * const program = sealMaterializationPlan({
 *   mode: "bootstrap",
 *   slug: "x-goal",
 *   packetPath: "goals/x-goal",
 *   entries: [],
 *   preservations: [],
 *   validations: [],
 *   conflicts: [{ reason: "slug-exists", message: "exists" }],
 * })
 * console.log(Effect.isEffect(program)) // true
 * ```
 *
 * @param fields - The plain plan fields, without a plan id.
 * @returns Effect yielding the sealed plan carrying its content address.
 * @category use-cases
 * @since 0.0.0
 */
export const sealMaterializationPlan = Effect.fnUntraced(function* (fields: {
  readonly mode: PlanMode;
  readonly slug: string;
  readonly packetPath: string;
  readonly entries: ReadonlyArray<PlanRow>;
  readonly preservations: ReadonlyArray<PreservationRow>;
  readonly validations: ReadonlyArray<ValidationRequirement>;
  readonly conflicts: ReadonlyArray<ConflictRow>;
  readonly towardArchetype?: PhaseArchetype;
  readonly templateSnapshotHash?: string;
}) {
  const preimage = canonicalJsonText({
    schemaVersion: "goal-materialization-plan/v1",
    compilerVersion: "goal-materialization-compiler/v1",
    ...fields,
  });
  const towardArchetypeFields = pipe(
    O.fromUndefinedOr(fields.towardArchetype),
    O.map((towardArchetype) => ({ towardArchetype })),
    O.getOrElse(() => ({}))
  );
  const templateSnapshotFields = pipe(
    O.fromUndefinedOr(fields.templateSnapshotHash),
    O.map((templateSnapshotHash) => ({ templateSnapshotHash })),
    O.getOrElse(() => ({}))
  );
  return MaterializationPlan.make({
    planId: `goal-plan/v1:${yield* sha256Hex(preimage)}`,
    mode: fields.mode,
    slug: fields.slug,
    packetPath: fields.packetPath,
    entries: A.map(fields.entries, (row) => PlanEntry.make(row)),
    preservations: A.map(fields.preservations, (row) => PlanPreservation.make(row)),
    validations: fields.validations,
    conflicts: A.map(fields.conflicts, (row) => PlanConflict.make(row)),
    ...towardArchetypeFields,
    ...templateSnapshotFields,
  });
});

/**
 * Compiles a bootstrap input into a content-addressed materialization plan.
 *
 * **Details**
 *
 * A total function of decoded input and the observed slug set: hashing goes
 * through Effect `Crypto`, so the compiler is an Effect rather than a pure
 * value. The observed slug set is an explicit argument the command handler
 * reads, so a `slug-exists` conflict is data the compiler emits — a conflicted
 * plan carries no entries. Every `create` entry carries its complete payload
 * bytes and digest, matching the ratified contract that the plan is the
 * complete deterministic description of the intended change.
 *
 * **Gotchas**
 *
 * - A seeded manifest's payload is its two-space pretty-printed JSON plus a trailing newline,
 *   and those exact bytes are digested.
 * - Cross-links to the provenance exploration are repo-root paths to the files the caller found
 *   on disk: a relative link copied from the exploration's ledger would resolve inside the goal.
 *
 * **Example** (Build the compile effect for a minimal plan)
 *
 * ```ts
 * import { compileMaterializationPlan } from "@beep/repo-cli/commands/Goals/Bootstrap"
 * import { BootstrapInput } from "@beep/repo-cli/commands/Goals/Bootstrap.schemas"
 * import * as Effect from "effect/Effect"
 *
 * const program = compileMaterializationPlan(
 *   BootstrapInput.make({
 *     slug: "example-goal",
 *     title: "Example Goal",
 *     mission: "Prove the plan compiler.",
 *     today: "2026-08-17",
 *   }),
 *   []
 * )
 * console.log(Effect.isEffect(program)) // true
 * ```
 *
 * @param input - The decoded bootstrap input; `today` is explicit, never a clock read.
 * @param existingSlugs - Every packet slug currently under `goals/`.
 * @returns Effect yielding the sealed plan; conflicted plans carry no entries.
 * @category use-cases
 * @since 0.0.0
 */
export const compileMaterializationPlan: {
  (
    input: BootstrapInput,
    existingSlugs: ReadonlyArray<string>
  ): Effect.Effect<MaterializationPlan, PlatformError.PlatformError, Digest.Digest>;
  (
    existingSlugs: ReadonlyArray<string>
  ): (input: BootstrapInput) => Effect.Effect<MaterializationPlan, PlatformError.PlatformError, Digest.Digest>;
} = dual(
  2,
  Effect.fnUntraced(function* (input: BootstrapInput, existingSlugs: ReadonlyArray<string>) {
    const packetPath = `goals/${input.slug}`;
    if (A.contains(existingSlugs, input.slug)) {
      return yield* sealMaterializationPlan({
        mode: "bootstrap",
        slug: input.slug,
        packetPath,
        entries: [],
        preservations: [],
        validations: [],
        conflicts: [
          {
            reason: "slug-exists",
            message: `Packet "${packetPath}" already exists; adopt it instead of bootstrapping over it.`,
          },
        ],
      });
    }

    const argument1 = `${packetPath}/ops/manifest.json`;
    const manifestPayload1 = yield* manifestPayload(input);
    const all1 = yield* Effect.all(
      [
        createRow(argument1, "generated", "Every byte derives from the input and the archetype.", manifestPayload1),
        createRow(
          `${packetPath}/README.md`,
          "generated-seed",
          "Written once from input; human-owned immediately after.",
          readmePayload(input)
        ),
        createRow(
          `${packetPath}/GOAL.md`,
          "generated-seed",
          "Written once from mission and scope inputs; human-owned immediately after.",
          goalMdPayload(input)
        ),
        createRow(
          `${packetPath}/SPEC.md`,
          "generated-seed",
          "Written once from input; human-owned immediately after.",
          specPayload(input)
        ),
        createRow(
          `${packetPath}/PLAN.md`,
          "generated-seed",
          "Written once from the archetype phase table; human-owned immediately after.",
          planPayload(input)
        ),
        createRow(
          `${packetPath}/research/SOURCES.md`,
          "generated-seed",
          "Written once from provenance inputs; human-owned immediately after.",
          sourcesPayload(input)
        ),
        createRow(`${packetPath}/research/.gitkeep`, "generated", "Directory marker.", "\n"),
        createRow(`${packetPath}/history/.gitkeep`, "generated", "Directory marker.", "\n"),
        createRow(`${packetPath}/history/reflections/.gitkeep`, "generated", "Directory marker.", ""),
      ],
      { concurrency: 1 }
    );
    const entries = A.appendAll(all1, [
      {
        path: "goals/INDEX.md",
        action: "report",
        ownership: "generated",
        reason:
          "Disposable projection owned by producer://goals/index; regenerate with `bun run beep goals index --write` after publish.",
      } satisfies PlanRow,
    ]);

    return yield* sealMaterializationPlan({
      mode: "bootstrap",
      slug: input.slug,
      packetPath,
      entries,
      preservations: [],
      validations: BOOTSTRAP_VALIDATIONS,
      conflicts: [],
    });
  })
);

/**
 * Renders a materialization plan as canonical pretty JSON.
 *
 * **Example** (Render a compiled plan)
 *
 * ```ts
 * import { renderMaterializationPlanJson } from "@beep/repo-cli/commands/Goals/Bootstrap"
 * import { MaterializationPlan } from "@beep/repo-cli/commands/Goals/Bootstrap.schemas"
 * import * as Effect from "effect/Effect"
 *
 * const plan = MaterializationPlan.make({
 *   planId: "goal-plan/v1:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
 *   mode: "bootstrap",
 *   slug: "x-goal",
 *   packetPath: "goals/x-goal",
 *   entries: [],
 *   preservations: [],
 *   validations: [],
 *   conflicts: [],
 * })
 * console.log(Effect.isEffect(renderMaterializationPlanJson(plan))) // true
 * ```
 *
 * @param plan - The sealed plan to render.
 * @returns The canonical pretty JSON text with a trailing newline.
 * @category formatting
 * @since 0.0.0
 */
export const renderMaterializationPlanJson: (plan: MaterializationPlan) => Effect.Effect<string, S.SchemaError> =
  Effect.fnUntraced(function* (plan: MaterializationPlan) {
    const encoded = yield* encodeUnknownMaterializationPlan(plan);
    return canonicalJsonTextPretty(encoded);
  });

/**
 * Renders a materialization plan for local human inspection.
 *
 * **Example** (Render headline counts)
 *
 * ```ts
 * import { renderMaterializationPlanHuman } from "@beep/repo-cli/commands/Goals/Bootstrap"
 * import { MaterializationPlan } from "@beep/repo-cli/commands/Goals/Bootstrap.schemas"
 *
 * const plan = MaterializationPlan.make({
 *   planId: "goal-plan/v1:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
 *   mode: "bootstrap",
 *   slug: "x-goal",
 *   packetPath: "goals/x-goal",
 *   entries: [],
 *   preservations: [],
 *   validations: [],
 *   conflicts: [],
 * })
 * console.log(renderMaterializationPlanHuman(plan).includes("plan-id:")) // true
 * ```
 *
 * @param plan - The sealed plan to render.
 * @returns One line per entry plus headline counts, conflicts, and validations.
 * @category formatting
 * @since 0.0.0
 */
export const renderMaterializationPlanHuman = (plan: MaterializationPlan): string => {
  const entryLines = A.map(
    plan.entries,
    (entry) => `  ${entry.action} [${entry.ownership}] ${entry.path}: ${entry.reason}`
  );
  const preservationLines = A.map(
    plan.preservations,
    (preservation) =>
      `  preserve-keys ${preservation.path}: ${A.join(preservation.unmodeledKeys, ", ")} (pre-image ${preservation.preImageDigest})`
  );
  const conflictLines = A.map(plan.conflicts, (conflict) => `  ${conflict.reason}: ${conflict.message}`);
  return A.join(
    [
      `plan-id: ${plan.planId}`,
      `mode: ${plan.mode} slug: ${plan.slug} packet: ${plan.packetPath}`,
      `entries (${A.length(plan.entries)})`,
      ...entryLines,
      `preservations (${A.length(plan.preservations)})`,
      ...preservationLines,
      `validations: ${A.join(plan.validations, ", ")}`,
      `conflicts (${A.length(plan.conflicts)})`,
      ...conflictLines,
    ],
    "\n"
  );
};

const slugFlag = Flag.String("slug").pipe(Flag.withDescription("New packet slug under goals/ (lowercase, hyphenated)"));
const titleFlag = Flag.String("title").pipe(Flag.withDescription("Human title for the packet"));
const missionFlag = Flag.String("mission").pipe(
  Flag.withDescription("One-line mission shown in the generated goals/INDEX.md")
);
const archetypeFlag = Flag.Literals("archetype", PhaseArchetype.literals).pipe(
  Flag.withDefault(PhaseArchetype.Enum["standard-delivery"]),
  Flag.withDescription("Ordered phase shape: standard-delivery (template phases) or report-first")
);
const providesFlag = Flag.String("provides").pipe(
  Flag.optional,
  Flag.withDescription("Comma-separated capability slugs this packet provides (namespace/name)")
);
const requiresFlag = Flag.String("requires").pipe(
  Flag.optional,
  Flag.withDescription("Comma-separated capability slugs this packet requires (namespace/name)")
);
const fromExplorationFlag = Flag.String("from-exploration").pipe(
  Flag.optional,
  Flag.withDescription("Source exploration slug recorded as provenance")
);
/**
 * The `--today` flag shared by the plan-compiling commands.
 *
 * **Example** (Read the flag)
 *
 * ```ts
 * import { planTodayFlag } from "@beep/repo-cli/commands/Goals/Bootstrap"
 *
 * console.log(typeof planTodayFlag) // "object"
 * ```
 *
 * @category cli-commands
 * @since 0.0.0
 */
export const planTodayFlag = Flag.String("today").pipe(
  Flag.optional,
  Flag.withDescription("Explicit ISO date (YYYY-MM-DD) for deterministic plans; defaults to the current date")
);
const planFlag = Flag.Boolean("plan").pipe(
  Flag.withDefault(false),
  Flag.withDescription("Compile and print the materialization plan for review")
);
const jsonFlag = Flag.Boolean("json").pipe(
  Flag.withDefault(false),
  Flag.withDescription("Print the plan as canonical JSON")
);

const parseCapabilityList = (label: string, raw: O.Option<string>) =>
  Effect.forEach(
    O.match(raw, {
      onNone: A.empty<string>,
      onSome: (text) => A.filter(A.map(Str.split(",")(text), Str.trim), Str.isNonEmpty),
    }),
    (candidate) =>
      isCapabilitySlug(candidate)
        ? Effect.succeed<CapabilitySlug>(candidate)
        : Effect.fail(
            GoalPlanInputError.new(`--${label} entry "${candidate}" is not a namespace/name capability slug.`)
          ),
    { concurrency: 1 }
  );

/**
 * Resolves the explicit plan date from a `--today` flag value.
 *
 * **Details**
 *
 * An absent flag reads the current date, the only clock read on the plan
 * path; a present value must already be an ISO date.
 *
 * **Example** (Resolve an explicit date)
 *
 * ```ts
 * import { resolveToday } from "@beep/repo-cli/commands/Goals/Bootstrap"
 * import * as Effect from "effect/Effect"
 * import * as O from "effect/Option"
 *
 * console.log(Effect.isEffect(resolveToday(O.some("2026-10-13")))) // true
 * ```
 *
 * @param raw - The optional `--today` flag text.
 * @returns Effect yielding a `YYYY-MM-DD` date, or a plan input error for malformed text.
 * @category use-cases
 * @since 0.0.0
 */
export const resolveToday = (raw: O.Option<string>) =>
  O.match(raw, {
    onNone: () => Effect.map(DateTime.now, DateTime.formatIsoDate),
    onSome: (text) =>
      /^\d{4}-\d{2}-\d{2}$/.test(text)
        ? Effect.succeed(text)
        : Effect.fail(GoalPlanInputError.new(`--today "${text}" is not an ISO date (YYYY-MM-DD).`)),
  });

const decodeSlug = (raw: string) =>
  decodeGoalSlug(raw).pipe(
    Effect.mapError((issue) => GoalPlanInputError.new(`--slug "${raw}" is invalid: ${issue.message}`))
  );

/**
 * Prints any compiled plan and fails closed when it carries conflicts.
 *
 * **Details**
 *
 * The shared report-then-gate step behind the materialization and graduation
 * plan commands: the rendering is printed first, then a non-zero conflict
 * count raises a reported exit naming `label`.
 *
 * **Example** (Report a conflict-free plan)
 *
 * ```ts
 * import { reportCompiledPlan } from "@beep/repo-cli/commands/Goals/Bootstrap"
 * import * as Effect from "effect/Effect"
 *
 * const program = reportCompiledPlan({
 *   json: false,
 *   renderJson: Effect.succeed("{}"),
 *   renderHuman: () => "plan-id: example",
 *   conflictCount: 0,
 *   label: "goals bootstrap",
 * })
 * console.log(Effect.isEffect(program)) // true
 * ```
 *
 * @param report - The renderings, the conflict count, and the command label for the exit message.
 * @returns Void when the count is zero; a reported non-zero exit otherwise.
 * @category use-cases
 * @since 0.0.0
 */
export const reportCompiledPlan = Effect.fn("Goals.reportCompiledPlan")(function* (report: {
  readonly json: boolean;
  readonly renderJson: Effect.Effect<string, S.SchemaError>;
  readonly renderHuman: () => string;
  readonly conflictCount: number;
  readonly label: string;
}) {
  if (report.json) {
    const rendered = yield* report.renderJson.pipe(
      Effect.mapError((issue) => GoalPlanInputError.new(`Failed to encode the plan: ${issue.message}`))
    );
    yield* Console.log(rendered);
  } else {
    yield* Console.log(report.renderHuman());
  }
  if (report.conflictCount > 0) {
    return yield* failWithReportedExit(`${report.label}: ${report.conflictCount} conflict(s).`);
  }
});

/**
 * Prints a compiled plan and fails closed when it carries conflicts.
 *
 * **Details**
 *
 * The plan is always printed before any failure is raised, so the operator
 * sees the conflicts alongside the non-zero exit — the same report-then-gate
 * shape the knowledge semantic-delta command uses.
 *
 * **Example** (Reference the reporter)
 *
 * ```ts
 * import { reportMaterializationPlan } from "@beep/repo-cli/commands/Goals/Bootstrap"
 *
 * console.log(typeof reportMaterializationPlan) // "function"
 * ```
 *
 * @param plan - The sealed plan to print.
 * @param json - Print canonical JSON instead of the human rendering.
 * @returns Void on a conflict-free plan; a reported non-zero exit otherwise.
 * @category use-cases
 * @since 0.0.0
 */
export const reportMaterializationPlan = Effect.fn("Goals.reportMaterializationPlan")(function* (
  plan: MaterializationPlan,
  json: boolean
) {
  return yield* reportCompiledPlan({
    json,
    renderJson: renderMaterializationPlanJson(plan),
    renderHuman: () => renderMaterializationPlanHuman(plan),
    conflictCount: A.length(plan.conflicts),
    label: `goals ${plan.mode}`,
  });
});

const runBootstrapPlan = Effect.fn("Goals.runBootstrapPlan")(function* (options: {
  readonly slug: string;
  readonly title: string;
  readonly mission: string;
  readonly archetype: PhaseArchetype;
  readonly provides: O.Option<string>;
  readonly requires: O.Option<string>;
  readonly fromExploration: O.Option<string>;
  readonly today: O.Option<string>;
  readonly plan: boolean;
  readonly json: boolean;
  readonly write: boolean;
  readonly expect: O.Option<string>;
}) {
  yield* requireOneMode(options);
  const slug = yield* decodeSlug(options.slug);
  const provides = yield* parseCapabilityList("provides", options.provides);
  const requires = yield* parseCapabilityList("requires", options.requires);
  const selfCycles = A.intersection(provides, requires);
  if (A.isReadonlyArrayNonEmpty(selfCycles)) {
    return yield* GoalPlanInputError.new(
      `--provides and --requires share ${A.join(selfCycles, ", ")}; a manifest cannot self-cycle a capability.`
    );
  }
  const today = yield* resolveToday(options.today);
  const provenanceFiles = yield* O.match(options.fromExploration, {
    onNone: () => Effect.succeed(A.empty<ExplorationPacketFile>()),
    onSome: (exploration) => listExplorationPacketFiles(exploration),
  });
  const input = BootstrapInput.make({
    slug,
    title: options.title,
    mission: options.mission,
    archetype: options.archetype,
    provides,
    requires,
    ...(O.isSome(options.fromExploration) ? { provenanceExploration: options.fromExploration.value } : {}),
    provenanceFiles,
    today,
  });
  const records = yield* listGoalPackets();
  const plan = yield* compileMaterializationPlan(
    input,
    A.map(records, (record) => record.slug)
  ).pipe(Effect.mapError(GoalPlanOperationalError.new("Failed to digest the materialization plan.")));
  if (options.write) {
    yield* writeReviewedPlan(plan, options.expect);
    return;
  }
  yield* reportMaterializationPlan(plan, options.json);
});

/**
 * `bun run beep goals bootstrap` — compile and print a packet materialization plan.
 *
 * **Example** (Log command name)
 *
 * ```ts
 * import { goalsBootstrapCommand } from "@beep/repo-cli/commands/Goals/Bootstrap"
 *
 * console.log(goalsBootstrapCommand.name)
 * ```
 *
 * @category commands
 * @since 0.0.0
 */
export const goalsBootstrapCommand = Command.make(
  "bootstrap",
  {
    slug: slugFlag,
    title: titleFlag,
    mission: missionFlag,
    archetype: archetypeFlag,
    provides: providesFlag,
    requires: requiresFlag,
    fromExploration: fromExplorationFlag,
    today: planTodayFlag,
    plan: planFlag,
    json: jsonFlag,
    write: materializeWriteFlag,
    expect: materializeExpectFlag,
  },
  Effect.fn(function* (options) {
    return yield* runBootstrapPlan(options).pipe(
      Effect.catchTags({
        GoalPlanInputError: Effect.fn(function* (error) {
          yield* Console.error(`[goals:bootstrap] ${error.message}`);
          return yield* failWithReportedExit(`goals bootstrap: ${error.message}`);
        }),
        GoalPlanOperationalError: Effect.fn(function* (error) {
          yield* Console.error(`[goals:bootstrap] ${error.message}`);
          return yield* failWithReportedExit(`goals bootstrap: ${error.message}`);
        }),
      })
    );
  })
).pipe(
  Command.withDescription(
    "Compile a packet materialization plan (--plan --json), or publish a reviewed one (--write --expect)"
  )
);
