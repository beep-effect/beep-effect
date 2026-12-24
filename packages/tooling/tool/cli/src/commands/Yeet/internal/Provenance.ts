/**
 * Schema-first pull-request provenance detection and privacy-bounded public rendering.
 *
 * **Gotchas**
 *
 * Local session identifiers and filesystem paths belong only to workstation
 * registry records. The versioned public projection is the sole input accepted
 * by the pull-request footer renderer.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { Git } from "@beep/git/Git";
import { GitCommand } from "@beep/git/GitCommand";
import { $RepoCliId } from "@beep/identity/packages";
import { Line } from "@beep/jsonl/Line";
import { renderPrettyCommandJson } from "@beep/repo-cli-kit/cli/Json";
import { LiteralKit } from "@beep/schema";
import * as O from "@beep/utils/Option";
import * as A from "effect/Array";
import * as Config from "effect/Config";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { dual, flow, pipe } from "effect/Function";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { adaptGitKitError } from "../../../internal/repo-run/index.ts";
import { RepositorySegment } from "../../../internal/state/WorkstationState.ts";
import { yeetGitOutputErrorAdapter } from "./GitErrorAdapter.ts";
import { mergePrProvenancePackets, PrProvenancePacket, PUBLIC_PACKET_LIMIT, packetPath } from "./PacketProvenance.ts";
import type * as Digest from "effect/crypto/Digest";
import type * as SecureRandom from "effect/crypto/SecureRandom";
import type * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

const $I = $RepoCliId.create("commands/Yeet/internal/Provenance");
const PrProvenancePath = S.NonEmptyString.pipe(
  $I.annoteSchema("PrProvenancePath", { description: "Absolute local path retained only in workstation state." })
);
const forbiddenGitBranchCharacter = /[\u0000-\u0020\u007f~^:?*[\\]/u;

/**
 * Git-valid branch name shared by local records and the public provenance projection.
 *
 * **Details**
 *
 * The refinement rejects option-like names, invalid path components, revision
 * syntax, controls, whitespace, and Git's forbidden ref characters.
 *
 * **Example** (Validate branch names)
 *
 * ```ts
 * import { PrProvenanceBranch } from "@beep/repo-cli/test/Yeet"
 * import * as S from "effect/Schema"
 *
 * console.log(S.is(PrProvenanceBranch)("feat/yeet-pr-resume-footer")) // true
 * console.log(S.is(PrProvenanceBranch)("branch with spaces")) // false
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const PrProvenanceBranch = S.NonEmptyString.check(
  S.makeFilter<string>(
    (branch) =>
      (!Str.startsWith("-")(branch) &&
        branch !== "@" &&
        O.isNone(Str.match(forbiddenGitBranchCharacter)(branch)) &&
        !Str.includes("..")(branch) &&
        !Str.includes("@{")(branch) &&
        !Str.startsWith("/")(branch) &&
        !Str.endsWith("/")(branch) &&
        !Str.endsWith(".")(branch) &&
        A.every(
          Str.split("/")(branch),
          (part) => Str.isNonEmpty(part) && !Str.startsWith(".")(part) && !Str.endsWith(".lock")(part)
        )) || { path: [], issue: "Expected a valid Git branch name" },
    $I.annote("PrProvenanceBranchCheck", { title: "Git branch", description: "A valid Git branch name." })
  )
).pipe($I.annoteSchema("PrProvenanceBranch", { description: "Git-valid provenance branch." }));
/**
 * Decoded Git branch accepted by {@link PrProvenanceBranch}.
 *
 * **Example** (Annotate a validated branch)
 *
 * ```ts
 * import { PrProvenanceBranch } from "@beep/repo-cli/test/Yeet"
 * import * as S from "effect/Schema"
 *
 * const branch: PrProvenanceBranch = S.decodeSync(PrProvenanceBranch)("feat/resume")
 * console.log(branch) // "feat/resume"
 * ```
 *
 * @see {@link PrProvenanceBranch} for the runtime validation schema.
 * @category type-level
 * @since 0.0.0
 */
export type PrProvenanceBranch = typeof PrProvenanceBranch.Type;

/**
 * Positive integer identifying a GitHub pull request.
 *
 * **Example** (Reject a non-positive number)
 *
 * ```ts
 * import { PrNumber } from "@beep/repo-cli/test/Yeet"
 * import * as S from "effect/Schema"
 *
 * console.log(S.is(PrNumber)(42)) // true
 * console.log(S.is(PrNumber)(0)) // false
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const PrNumber = S.Int.check(S.isGreaterThan(0)).pipe(
  $I.annoteSchema("PrNumber", { description: "Positive GitHub pull-request number." })
);
/**
 * Decoded positive pull-request number produced by {@link PrNumber}.
 *
 * **Example** (Annotate a pull-request number)
 *
 * ```ts
 * import { PrNumber } from "@beep/repo-cli/test/Yeet"
 * import * as S from "effect/Schema"
 *
 * const pr: PrNumber = S.decodeSync(PrNumber)(42)
 * console.log(pr) // 42
 * ```
 *
 * @see {@link PrNumber} for the runtime validation schema.
 * @category type-level
 * @since 0.0.0
 */
export type PrNumber = typeof PrNumber.Type;

/**
 * **Example** (Inspect supported harnesses)
 *
 * ```ts
 * import { PrProvenanceHarness } from "@beep/repo-cli/test/Yeet"
 *
 * console.log(PrProvenanceHarness.literals) // ["claude-code", "codex", "cursor", "grok", "junie", "unknown"]
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const PrProvenanceHarness = LiteralKit(["claude-code", "codex", "cursor", "grok", "junie", "unknown"]).pipe(
  $I.annoteSchema("PrProvenanceHarness", { description: "Harness owning a recorded agent session." })
);
/**
 * Harness identifier decoded by {@link PrProvenanceHarness}.
 *
 * **Example** (Type a Codex harness)
 *
 * ```ts
 * import type { PrProvenanceHarness } from "@beep/repo-cli/test/Yeet"
 *
 * const harness: PrProvenanceHarness = "codex"
 * console.log(harness) // "codex"
 * ```
 *
 * @see {@link PrProvenanceHarness} for the supported runtime values.
 * @category type-level
 * @since 0.0.0
 */
export type PrProvenanceHarness = typeof PrProvenanceHarness.Type;
/**
 * Harness entrypoint recorded to distinguish desktop, CLI, and nested agent launches.
 *
 * **Example** (Inspect supported entrypoints)
 *
 * ```ts
 * import { PrProvenanceEntrypoint } from "@beep/repo-cli/test/Yeet"
 *
 * console.log(PrProvenanceEntrypoint.literals.includes("codex-tui")) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const PrProvenanceEntrypoint = LiteralKit([
  "claude-desktop",
  "cli",
  "sdk-cli",
  "codex-exec",
  "codex-tui",
  "t3-code",
  "unknown",
]).pipe($I.annoteSchema("PrProvenanceEntrypoint", { description: "Agent harness entrypoint." }));
/**
 * Entrypoint identifier decoded by {@link PrProvenanceEntrypoint}.
 *
 * **Example** (Type a desktop entrypoint)
 *
 * ```ts
 * import type { PrProvenanceEntrypoint } from "@beep/repo-cli/test/Yeet"
 *
 * const entrypoint: PrProvenanceEntrypoint = "claude-desktop"
 * console.log(entrypoint) // "claude-desktop"
 * ```
 *
 * @see {@link PrProvenanceEntrypoint} for the supported runtime values.
 * @category type-level
 * @since 0.0.0
 */
export type PrProvenanceEntrypoint = typeof PrProvenanceEntrypoint.Type;
/**
 * Pull-request lifecycle action attributed to a recorded agent session.
 *
 * **Example** (Inspect lifecycle roles)
 *
 * ```ts
 * import { PrProvenanceRole } from "@beep/repo-cli/test/Yeet"
 *
 * console.log(PrProvenanceRole.literals) // ["created", "pushed", "monitored"]
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const PrProvenanceRole = LiteralKit(["created", "pushed", "monitored"]).pipe(
  $I.annoteSchema("PrProvenanceRole", { description: "PR lifecycle action recorded for a session." })
);
/**
 * **Example** (Type a publishing role)
 *
 * ```ts
 * import type { PrProvenanceRole } from "@beep/repo-cli/test/Yeet"
 *
 * const role: PrProvenanceRole = "pushed"
 * console.log(role) // "pushed"
 * ```
 *
 * @see {@link PrProvenanceRole} for the supported runtime values.
 * @category type-level
 * @since 0.0.0
 */
export type PrProvenanceRole = typeof PrProvenanceRole.Type;
/**
 * What a publish did about a readiness monitor.
 *
 * **Example** (Inspect publish outcomes)
 *
 * ```ts
 * import { PrPublishMonitor } from "@beep/repo-cli/test/Yeet"
 *
 * console.log(PrPublishMonitor.literals) // ["requested", "not-started"]
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const PrPublishMonitor = LiteralKit(["requested", "not-started"]).pipe(
  $I.annoteSchema("PrPublishMonitor", {
    description: "Whether a publish asked for a readiness monitor or was told to start none.",
  })
);
/**
 * **Example** (Type a publish that starts no monitor)
 *
 * ```ts
 * import type { PrPublishMonitor } from "@beep/repo-cli/test/Yeet"
 *
 * const monitor: PrPublishMonitor = "not-started"
 * console.log(monitor) // "not-started"
 * ```
 *
 * @see {@link PrPublishMonitor} for the supported runtime values.
 * @category type-level
 * @since 0.0.0
 */
export type PrPublishMonitor = typeof PrPublishMonitor.Type;
/**
 * What the public footer says about the pull request's readiness monitor.
 *
 * **Details**
 *
 * `started` comes only from a monitor's own registry row, so a submission that
 * failed keeps reading `requested`.
 *
 * **Example** (Inspect footer states)
 *
 * ```ts
 * import { PublicPrMonitor } from "@beep/repo-cli/test/Yeet"
 *
 * console.log(PublicPrMonitor.literals) // ["requested", "not-started", "started"]
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const PublicPrMonitor = LiteralKit([...PrPublishMonitor.literals, "started"]).pipe(
  $I.annoteSchema("PublicPrMonitor", {
    description: "Readiness monitor state named in the public provenance footer.",
  })
);
/**
 * **Example** (Type a running monitor)
 *
 * ```ts
 * import type { PublicPrMonitor } from "@beep/repo-cli/test/Yeet"
 *
 * const monitor: PublicPrMonitor = "started"
 * console.log(monitor) // "started"
 * ```
 *
 * @see {@link PublicPrMonitor} for the supported runtime values.
 * @category type-level
 * @since 0.0.0
 */
export type PublicPrMonitor = typeof PublicPrMonitor.Type;
/**
 * Evidence source attached to a locally discovered Claude display name.
 *
 * **Gotchas**
 *
 * A source does not make a name public-safe; label projection applies a separate
 * allowlist and exposes only user or derived names when labels are enabled.
 *
 * **Example** (Inspect name sources)
 *
 * ```ts
 * import { PrProvenanceNameSource } from "@beep/repo-cli/test/Yeet"
 *
 * console.log(PrProvenanceNameSource.literals.includes("user")) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const PrProvenanceNameSource = LiteralKit([
  "user",
  "derived",
  "peer",
  "collision",
  "auto",
  "hook",
  "unknown",
]).pipe($I.annoteSchema("PrProvenanceNameSource", { description: "Source of a local Claude display name." }));
/**
 * Display-name evidence source decoded by {@link PrProvenanceNameSource}.
 *
 * **Example** (Type a derived name source)
 *
 * ```ts
 * import type { PrProvenanceNameSource } from "@beep/repo-cli/test/Yeet"
 *
 * const source: PrProvenanceNameSource = "derived"
 * console.log(source) // "derived"
 * ```
 *
 * @see {@link PrProvenanceNameSource} for the supported runtime values.
 * @category type-level
 * @since 0.0.0
 */
export type PrProvenanceNameSource = typeof PrProvenanceNameSource.Type;
/**
 * Evidence source used to resolve the working directory for a resumable session.
 *
 * **Example** (Inspect session-home sources)
 *
 * ```ts
 * import { PrProvenanceSessionHomeSource } from "@beep/repo-cli/test/Yeet"
 *
 * console.log(PrProvenanceSessionHomeSource.literals) // ["transcript", "index", "checkout"]
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const PrProvenanceSessionHomeSource = LiteralKit(["transcript", "index", "checkout"]).pipe(
  $I.annoteSchema("PrProvenanceSessionHomeSource", { description: "Evidence source for the local session home." })
);
/**
 * **Example** (Type a transcript source)
 *
 * ```ts
 * import type { PrProvenanceSessionHomeSource } from "@beep/repo-cli/test/Yeet"
 *
 * const source: PrProvenanceSessionHomeSource = "transcript"
 * console.log(source) // "transcript"
 * ```
 *
 * @see {@link PrProvenanceSessionHomeSource} for the supported runtime values.
 * @category type-level
 * @since 0.0.0
 */
export type PrProvenanceSessionHomeSource = typeof PrProvenanceSessionHomeSource.Type;

const labelPattern = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/u;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;
const longHexPattern = /[0-9a-f]{16,}/iu;
/**
 * Short public-safe label admitted by a positive character and identifier allowlist.
 *
 * **Gotchas**
 *
 * UUIDs, long hexadecimal identifiers, path-like forms, and lock-file suffixes
 * are rejected even when their individual characters would otherwise be valid.
 *
 * **Example** (Validate public labels)
 *
 * ```ts
 * import { PrProvenanceLabel } from "@beep/repo-cli/test/Yeet"
 * import * as S from "effect/Schema"
 *
 * console.log(S.is(PrProvenanceLabel)("beep-effect10")) // true
 * console.log(S.is(PrProvenanceLabel)("019f359b-6a16-77e2-bea9-47cf6b2092af")) // false
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const PrProvenanceLabel = S.NonEmptyString.check(
  S.makeFilter<string>(
    (value) =>
      (labelPattern.test(value) &&
        !Str.includes("..")(value) &&
        !Str.endsWith(".lock")(value) &&
        !uuidPattern.test(value) &&
        !longHexPattern.test(value)) || { path: [], issue: "Expected a public-safe provenance label" },
    $I.annote("PrProvenanceLabelCheck", {
      title: "Public provenance label",
      description: "A short slug excluding UUID and long hexadecimal identifiers.",
    })
  )
).pipe($I.annoteSchema("PrProvenanceLabel", { description: "Public-safe workspace or Claude display label." }));
/**
 * Decoded public label accepted by {@link PrProvenanceLabel}.
 *
 * **Example** (Annotate a workspace label)
 *
 * ```ts
 * import { PrProvenanceLabel } from "@beep/repo-cli/test/Yeet"
 * import * as S from "effect/Schema"
 *
 * const label: PrProvenanceLabel = S.decodeSync(PrProvenanceLabel)("beep-effect10")
 * console.log(label) // "beep-effect10"
 * ```
 *
 * @see {@link PrProvenanceLabel} for the runtime validation schema.
 * @category type-level
 * @since 0.0.0
 */
export type PrProvenanceLabel = typeof PrProvenanceLabel.Type;
/**
 * Public-safe model slug retained in the projected agent ledger.
 *
 * **Example** (Validate model slugs)
 *
 * ```ts
 * import { PrProvenanceModel } from "@beep/repo-cli/test/Yeet"
 * import * as S from "effect/Schema"
 *
 * console.log(S.is(PrProvenanceModel)("claude-sonnet-4.5")) // true
 * console.log(S.is(PrProvenanceModel)("model with spaces")) // false
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const PrProvenanceModel = S.NonEmptyString.check(
  S.makeFilter<string>(
    (value) =>
      (/^[a-z0-9][a-z0-9.()_-]{0,63}$/u.test(value) && !uuidPattern.test(value) && !longHexPattern.test(value)) || {
        path: [],
        issue: "Expected a public model slug",
      },
    $I.annote("PrProvenanceModelCheck", {
      title: "Model slug",
      description: "A public model identifier excluding UUID and long hexadecimal shapes.",
    })
  )
).pipe($I.annoteSchema("PrProvenanceModel", { description: "Public model slug, or unknown." }));
/**
 * Decoded model slug accepted by {@link PrProvenanceModel}.
 *
 * **Example** (Annotate a model slug)
 *
 * ```ts
 * import { PrProvenanceModel } from "@beep/repo-cli/test/Yeet"
 * import * as S from "effect/Schema"
 *
 * const model: PrProvenanceModel = S.decodeSync(PrProvenanceModel)("gpt-5.4")
 * console.log(model) // "gpt-5.4"
 * ```
 *
 * @see {@link PrProvenanceModel} for the runtime validation schema.
 * @category type-level
 * @since 0.0.0
 */
export type PrProvenanceModel = typeof PrProvenanceModel.Type;

/**
 * GitHub repository a checkout's pull requests live in: the target of every
 * GitHub API call and the partition of the PR-session registry. A checkout's
 * workstation-state key is `CheckoutRepository`, which may name another host.
 *
 * **Example** (Construct a repository key)
 *
 * ```ts
 * import { PrRepository } from "@beep/repo-cli/test/Yeet"
 *
 * const repository = PrRepository.make({
 *   host: "github.com",
 *   owner: "beep-effect",
 *   name: "beep-effect",
 * })
 * console.log(repository.owner) // "beep-effect"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class PrRepository extends S.Opaque<PrRepository, { readonly brand: unique symbol }>()(
  S.Struct({ host: S.tag("github.com"), owner: RepositorySegment, name: RepositorySegment }).pipe(
    $I.annoteSchema("PrRepository", { description: "GitHub repository a checkout's pull requests live in." })
  )
) {}
/**
 * Workstation-local harness identity and filesystem evidence for one agent session.
 *
 * **Gotchas**
 *
 * Session identifiers, local paths, and session names must stay inside local
 * registry state; callers publish only the result of {@link toPublicPrProvenance}.
 *
 * **Example** (Construct local Codex provenance)
 *
 * ```ts
 * import { PrProvenance } from "@beep/repo-cli/test/Yeet"
 * import * as O from "effect/Option"
 *
 * const provenance = PrProvenance.make({
 *   branch: "feat/yeet-pr-resume-footer",
 *   harness: "codex",
 *   hostHarness: O.none(),
 *   sessionId: O.some("thread-local-only"),
 *   hostSessionId: O.none(),
 *   sessionHome: O.some("/worktrees/beep-effect10"),
 *   sessionHomeSource: "transcript",
 *   entrypoint: "codex-tui",
 *   sessionName: O.none(),
 *   nameSource: "unknown",
 *   model: "gpt-6.3-astra",
 *   clonePath: "/src/beep-effect",
 *   checkoutPath: "/worktrees/beep-effect10",
 *   worktreePath: O.some("/worktrees/beep-effect10"),
 *   workspace: "beep-effect10",
 *   sessionWorkspace: O.none(),
 *   childSession: false,
 * })
 * console.log(provenance.harness) // "codex"
 * ```
 *
 * @see {@link toPublicPrProvenance} for the sole public projection boundary.
 * @category models
 * @since 0.0.0
 */
export class PrProvenance extends S.Class<PrProvenance, { readonly brand: unique symbol }>($I`PrProvenance`)(
  {
    branch: PrProvenanceBranch,
    harness: PrProvenanceHarness,
    hostHarness: S.OptionFromNullOr(PrProvenanceHarness),
    sessionId: S.OptionFromNullOr(S.String),
    hostSessionId: S.OptionFromNullOr(S.String),
    sessionHome: S.OptionFromNullOr(PrProvenancePath),
    sessionHomeSource: PrProvenanceSessionHomeSource,
    entrypoint: PrProvenanceEntrypoint,
    sessionName: S.OptionFromNullOr(S.String),
    nameSource: PrProvenanceNameSource,
    model: PrProvenanceModel,
    clonePath: PrProvenancePath,
    checkoutPath: PrProvenancePath,
    worktreePath: S.OptionFromNullOr(PrProvenancePath),
    workspace: PrProvenanceLabel,
    sessionWorkspace: S.OptionFromNullOr(PrProvenanceLabel),
    childSession: S.Boolean,
  },
  $I.annote("PrProvenance", { description: "Workstation-local agent identity and filesystem provenance." })
) {}
const GitSha = S.NonEmptyString.pipe($I.annoteSchema("GitSha", { description: "Git commit identifier." }));
/**
 * Durable append-only row linking a local agent session to a pull-request action.
 *
 * **Details**
 *
 * Later actions append new rows rather than mutating earlier history; projection
 * sorts and deduplicates the accumulated rows when building a public footer.
 *
 * **Example** (Construct a registry row)
 *
 * ```ts
 * import { PrRepository, PrSessionRecord } from "@beep/repo-cli/test/Yeet"
 * import * as DateTime from "effect/DateTime";
 * import * as O from "effect/Option"
 *
 * const record = PrSessionRecord.make({
 *   schemaVersion: 1,
 *   repository: PrRepository.make({ host: "github.com", owner: "beep-effect", name: "beep-effect" }),
 *   prNumber: O.some(42),
 *   prUrl: O.some("https://github.com/beep-effect/beep-effect/pull/42"),
 *   branch: "feat/yeet-pr-resume-footer",
 *   harness: "claude-code",
 *   hostHarness: O.none(),
 *   sessionId: O.some("session-local-only"),
 *   hostSessionId: O.none(),
 *   sessionHome: O.some("/worktrees/beep-effect10"),
 *   sessionHomeSource: "transcript",
 *   entrypoint: "claude-desktop",
 *   sessionName: O.some("footer-revival"),
 *   nameSource: "user",
 *   model: "gpt-6.3-astra",
 *   clonePath: "/src/beep-effect",
 *   checkoutPath: "/worktrees/beep-effect10",
 *   worktreePath: O.some("/worktrees/beep-effect10"),
 *   workspace: "beep-effect10",
 *   sessionWorkspace: O.none(),
 *   childSession: false,
 *   headSha: "abcdef123456",
 *   runId: "run-42",
 *   role: "created",
 *   recordedAt: DateTime.makeUnsafe("2026-09-03T12:00:00Z"),
 * })
 * console.log(record.role) // "created"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class PrSessionRecord extends PrProvenance.extend<PrSessionRecord>($I`PrSessionRecord`)(
  {
    schemaVersion: S.tag(1),
    repository: PrRepository,
    prNumber: S.OptionFromNullOr(PrNumber),
    prUrl: S.OptionFromNullOr(S.String),
    headSha: GitSha,
    runId: S.String,
    role: PrProvenanceRole,
    recordedAt: S.DateTimeUtcFromString,
    monitor: PrPublishMonitor.pipe(S.optionalKey),
    packets: S.Array(PrProvenancePacket).pipe(
      S.withConstructorDefault(Effect.succeed(A.empty<PrProvenancePacket>())),
      S.withDecodingDefaultKey(Effect.succeed(A.empty<PrProvenancePacket>()))
    ),
  },
  $I.annote("PrSessionRecord", { description: "Durable local record linking a PR action to an agent session." })
) {}
/**
 * Public-safe agent ledger entry projected from a local session record.
 *
 * **Details**
 *
 * The entry contains only allowlisted display fields and lifecycle facts; local
 * session identifiers, paths, commands, and timestamps are absent by design.
 *
 * **Example** (Construct a public agent entry)
 *
 * ```ts
 * import { PublicAgent } from "@beep/repo-cli/test/Yeet"
 * import * as O from "effect/Option"
 *
 * const agent = PublicAgent.make({
 *   harness: "codex",
 *   entrypoint: "codex-tui",
 *   hostHarness: O.none(),
 *   model: "gpt-6.3-astra",
 *   label: O.none(),
 *   workspace: O.some("beep-effect10"),
 *   role: "pushed",
 * })
 * console.log(agent.role) // "pushed"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class PublicAgent extends S.Opaque<PublicAgent, { readonly brand: unique symbol }>()(
  S.Struct({
    harness: PrProvenanceHarness,
    entrypoint: PrProvenanceEntrypoint,
    hostHarness: S.OptionFromNullOr(PrProvenanceHarness),
    model: PrProvenanceModel,
    label: S.OptionFromNullOr(PrProvenanceLabel),
    workspace: S.OptionFromNullOr(PrProvenanceLabel),
    role: PrProvenanceRole,
  }).pipe($I.annoteSchema("PublicAgent", { description: "Public-safe agent ledger entry." }))
) {}
/**
 * Legacy version-one footer payload retained only so existing footers can be replaced.
 *
 * **Gotchas**
 *
 * New rendering uses {@link PublicPrProvenance}; this shape is a read-only
 * compatibility boundary and must not become a source of local registry state.
 *
 * **Example** (Decode a legacy payload)
 *
 * ```ts
 * import { PublicPrProvenanceV1 } from "@beep/repo-cli/test/Yeet"
 *
 * const legacy = PublicPrProvenanceV1.make({
 *   schemaVersion: 1,
 *   branch: "feat/legacy-footer",
 *   harness: "codex",
 * })
 * console.log(legacy.schemaVersion) // 1
 * ```
 *
 * @see {@link PublicPrProvenance} for the current public payload.
 * @category models
 * @since 0.0.0
 */
export class PublicPrProvenanceV1 extends S.Opaque<PublicPrProvenanceV1, { readonly brand: unique symbol }>()(
  S.Struct({ schemaVersion: S.tag(1), branch: PrProvenanceBranch, harness: PrProvenanceHarness }).pipe(
    $I.annoteSchema("PublicPrProvenanceV1", {
      description: "Legacy public provenance payload accepted only while replacing a footer.",
    })
  )
) {}
/**
 * Version-two public provenance payload permitted to cross into a GitHub PR body.
 *
 * **Gotchas**
 *
 * This is the public boundary: it deliberately has no session identifier,
 * filesystem path, resume command, timestamp, or local run identifier.
 *
 * **Example** (Construct public provenance)
 *
 * ```ts
 * import { PublicAgent, PublicPrProvenance } from "@beep/repo-cli/test/Yeet"
 * import * as O from "effect/Option"
 *
 * const provenance = PublicPrProvenance.make({
 *   schemaVersion: 2,
 *   pr: O.some(42),
 *   branch: "feat/yeet-pr-resume-footer",
 *   workspace: "beep-effect10",
 *   agents: [PublicAgent.make({
 *     harness: "codex",
 *     entrypoint: "codex-tui",
 *     hostHarness: O.none(),
 *     model: "gpt-6.3-astra",
 *     label: O.none(),
 *     workspace: O.some("beep-effect10"),
 *     role: "pushed",
 *   })],
 * })
 * console.log(provenance.agents.length) // 1
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class PublicPrProvenance extends S.Opaque<PublicPrProvenance, { readonly brand: unique symbol }>()(
  S.Struct({
    schemaVersion: S.tag(2),
    pr: S.OptionFromNullOr(PrNumber),
    branch: PrProvenanceBranch,
    workspace: PrProvenanceLabel,
    agents: S.Array(PublicAgent).check(S.isMaxLength(4)),
    packets: S.Array(PrProvenancePacket)
      .check(S.isMinLength(1), S.isMaxLength(PUBLIC_PACKET_LIMIT))
      .pipe(S.optionalKey),
    otherPacketCount: S.Int.check(S.isGreaterThan(0)).pipe(S.optionalKey),
    monitor: PublicPrMonitor.pipe(S.optionalKey),
  }).pipe(
    $I.annoteSchema("PublicPrProvenance", { description: "Only provenance data permitted to enter a GitHub PR body." })
  )
) {}
/**
 * Union schema decoding either replaceable legacy or current public footer data.
 *
 * **Example** (Recognize a current payload)
 *
 * ```ts
 * import { PublicPrProvenanceAny } from "@beep/repo-cli/test/Yeet"
 * import * as S from "effect/Schema"
 *
 * const input = { schemaVersion: 2, pr: null, branch: "feat/footer", workspace: "beep-effect10", agents: [] }
 * console.log(S.is(PublicPrProvenanceAny)(input)) // true
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const PublicPrProvenanceAny = S.Union([PublicPrProvenanceV1, PublicPrProvenance]).pipe(
  $I.annoteSchema("PublicPrProvenanceAny", { description: "Read-only union of replaceable public footer payloads." })
);
/**
 * Decoded legacy-or-current footer value produced by {@link PublicPrProvenanceAny}.
 *
 * **Example** (Narrow by schema version)
 *
 * ```ts
 * import { PublicPrProvenanceAny } from "@beep/repo-cli/test/Yeet"
 * import * as S from "effect/Schema"
 *
 * const value: PublicPrProvenanceAny = S.decodeSync(PublicPrProvenanceAny)({
 *   schemaVersion: 1,
 *   branch: "feat/legacy-footer",
 *   harness: "codex",
 * })
 * console.log(value.schemaVersion) // 1
 * ```
 *
 * @see {@link PublicPrProvenanceAny} for the runtime union schema.
 * @category type-level
 * @since 0.0.0
 */
export type PublicPrProvenanceAny = typeof PublicPrProvenanceAny.Type;

const decodePrProvenanceEntrypoint = S.decodeUnknownOption(PrProvenanceEntrypoint);
const decodePrProvenanceLabel = S.decodeUnknownOption(PrProvenanceLabel);
const decodePrProvenanceNameSource = S.decodeUnknownOption(PrProvenanceNameSource);
const decodePrProvenanceModel = S.decodeUnknownOption(PrProvenanceModel);
const decodePrProvenanceLabelOption = S.decodeOption(PrProvenanceLabel);
const decodePrProvenanceModelOption = S.decodeOption(PrProvenanceModel);
const recordOrder = Order.mapInput(
  Order.Number,
  (record: PrSessionRecord) => -DateTime.toEpochMillis(record.recordedAt)
);
const publicLabel = (record: PrSessionRecord, enabled: boolean): O.Option<PrProvenanceLabel> =>
  enabled && record.harness === "claude-code" && (record.nameSource === "user" || record.nameSource === "derived")
    ? O.flatMap(record.sessionName, decodePrProvenanceLabel)
    : O.none();
const sameSession = (left: PrSessionRecord, right: PrSessionRecord): boolean =>
  O.isSome(left.sessionId) && O.isSome(right.sessionId)
    ? left.harness === right.harness && left.sessionId.value === right.sessionId.value
    : left.harness === right.harness && left.runId === right.runId;

const publicMonitor = (records: ReadonlyArray<PrSessionRecord>): O.Option<PublicPrMonitor> =>
  A.some(records, (record) => record.role === "monitored")
    ? O.some("started")
    : A.findFirst(A.sort(records, recordOrder), (record) => O.fromUndefinedOr(record.monitor));

/**
 * Collapse append-only lifecycle history to the newest row for each distinct session.
 *
 * **Details**
 *
 * The newest row retains the most recent role and metadata. Rows without a
 * session identifier are distinguished by harness and run id.
 *
 * **Example** (Collapse repeated lifecycle rows)
 *
 * ```ts
 * import { distinctPrSessions } from "@beep/repo-cli/test/Yeet"
 *
 * console.log(distinctPrSessions([]).length) // 0
 * ```
 *
 * @param records - Append-only local rows to order and collapse.
 * @returns Newest-first rows with one entry per harness session.
 * @category projections
 * @since 0.0.0
 */
export const distinctPrSessions = (records: ReadonlyArray<PrSessionRecord>): ReadonlyArray<PrSessionRecord> => {
  const sorted = A.sort(records, recordOrder);
  return A.filter(sorted, (record, index) => A.every(A.take(sorted, index), (prior) => !sameSession(record, prior)));
};
/**
 * Project append-only local registry rows through the sole public-provenance boundary.
 *
 * **Details**
 *
 * Rows are sorted newest-first, deduplicated by session, and capped at four
 * public agent entries. Filesystem paths, session ids, run ids, and timestamps
 * cannot cross the output schema. Active packets are the union of the rows
 * recorded at the newest row's head, so a packet the current head no longer
 * links drops out. The readiness monitor reads `started` once any monitor
 * recorded its own row, otherwise what the newest publish did about one.
 *
 * **Gotchas**
 *
 * Claude display labels are included only when label publication is enabled,
 * the source is `user` or `derived`, and the value passes {@link PrProvenanceLabel}.
 *
 * **Example** (Project one local row)
 *
 * ```ts
 * import { PrRepository, PrSessionRecord, toPublicPrProvenance } from "@beep/repo-cli/test/Yeet"
 * import * as DateTime from "effect/DateTime";
 * import * as O from "effect/Option"
 *
 * const record = PrSessionRecord.make({
 *   schemaVersion: 1,
 *   repository: PrRepository.make({ host: "github.com", owner: "beep-effect", name: "beep-effect" }),
 *   prNumber: O.some(42),
 *   prUrl: O.some("https://github.com/beep-effect/beep-effect/pull/42"),
 *   branch: "feat/yeet-pr-resume-footer",
 *   harness: "claude-code",
 *   hostHarness: O.none(),
 *   sessionId: O.some("session-local-only"),
 *   hostSessionId: O.none(),
 *   sessionHome: O.some("/worktrees/beep-effect10"),
 *   sessionHomeSource: "transcript",
 *   entrypoint: "claude-desktop",
 *   sessionName: O.some("footer-revival"),
 *   nameSource: "user",
 *   model: "gpt-6.3-astra",
 *   clonePath: "/src/beep-effect",
 *   checkoutPath: "/worktrees/beep-effect10",
 *   worktreePath: O.some("/worktrees/beep-effect10"),
 *   workspace: "beep-effect10",
 *   sessionWorkspace: O.none(),
 *   childSession: false,
 *   headSha: "abcdef123456",
 *   runId: "run-42",
 *   role: "created",
 *   recordedAt: DateTime.makeUnsafe("2026-09-03T12:00:00Z"),
 * })
 * const publicValue = toPublicPrProvenance([record], O.some(42), true)
 * console.log(publicValue.agents[0]?.label) // { _id: "Option", _tag: "Some", value: "footer-revival" }
 * ```
 *
 * @param records - Non-empty local history for one repository and pull request.
 * @param pr - Pull-request number to expose in the workstation-only resume fence.
 * @param labelsEnabled - Whether eligible public-safe Claude display labels may be projected.
 * @returns A version-two payload containing only fields permitted in the public PR body.
 * @category projections
 * @since 0.0.0
 */
export const toPublicPrProvenance: {
  (
    records: readonly [PrSessionRecord, ...Array<PrSessionRecord>],
    pr: O.Option<PrNumber>,
    labelsEnabled: boolean
  ): PublicPrProvenance;
  (
    pr: O.Option<PrNumber>,
    labelsEnabled: boolean
  ): (records: readonly [PrSessionRecord, ...Array<PrSessionRecord>]) => PublicPrProvenance;
} = dual(
  3,
  (
    records: readonly [PrSessionRecord, ...Array<PrSessionRecord>],
    pr: O.Option<PrNumber>,
    labelsEnabled: boolean
  ): PublicPrProvenance => {
    const agents = pipe(
      distinctPrSessions(records),
      A.take(4),
      A.map((record) =>
        PublicAgent.make({
          harness: record.harness,
          entrypoint: record.entrypoint,
          hostHarness: record.hostHarness,
          model: record.model,
          label: publicLabel(record, labelsEnabled),
          workspace: record.sessionWorkspace,
          role: record.role,
        })
      )
    );
    // Packets describe one head: rows recorded at older heads would keep a
    // reverted edit or a packet closed on the base listed for good.
    const newest = A.headNonEmpty(A.sort(records, recordOrder));
    const packets = pipe(
      records,
      A.filter((record) => record.headSha === newest.headSha),
      A.flatMap((record) => record.packets),
      mergePrProvenancePackets
    );
    const other = A.length(packets) - PUBLIC_PACKET_LIMIT;
    return PublicPrProvenance.make({
      schemaVersion: 2,
      pr,
      branch: records[0].branch,
      workspace: records[0].workspace,
      agents,
      ...(A.isReadonlyArrayNonEmpty(packets) ? { packets: A.take(packets, PUBLIC_PACKET_LIMIT) } : {}),
      ...(other > 0 ? { otherPacketCount: other } : {}),
      ...O.getSomesStruct({ monitor: publicMonitor(records) }),
    });
  }
);

const encodePublic = S.encodeUnknownResult(S.fromJsonString(PublicPrProvenance));
const escapeHtml: (value: string) => string = flow(
  Str.replaceAll("&", "&amp;"),
  Str.replaceAll("<", "&lt;"),
  Str.replaceAll(">", "&gt;"),
  Str.replaceAll("`", "&#96;"),
  Str.replaceAll("\r", "&#13;"),
  Str.replaceAll("\n", "&#10;")
);
const escapeComment: (value: string) => string = flow(
  Str.replaceAll("&", "\\u0026"),
  Str.replaceAll("<", "\\u003c"),
  Str.replaceAll(">", "\\u003e")
);
/**
 * Render the only public resume command fence accepted by Yeet.
 *
 * **Gotchas**
 *
 * The argument is typed as {@link PrNumber}; accepting arbitrary strings here
 * would allow shell syntax into the otherwise fixed public command.
 *
 * **Example** (Render a typed resume fence)
 *
 * ```ts
 * import { PrNumber, renderResumeFence } from "@beep/repo-cli/test/Yeet"
 * import * as S from "effect/Schema"
 *
 * const pr = S.decodeSync(PrNumber)(42)
 * console.log(renderResumeFence(pr))
 * // ```sh
 * // bun run beep yeet resume 42
 * // ```
 * ```
 *
 * @param pr - Validated positive pull-request number embedded in the fixed command.
 * @returns A shell-fenced `yeet resume` command containing only the PR number.
 * @category formatting
 * @since 0.0.0
 */
export const renderResumeFence = (pr: PrNumber): string => `\`\`\`sh\nbun run beep yeet resume ${pr}\n\`\`\``;
const entrypointText = (entrypoint: PrProvenanceEntrypoint): string =>
  ({
    "claude-desktop": "desktop",
    cli: "cli",
    "sdk-cli": "sdk-cli",
    "codex-exec": "exec",
    "codex-tui": "tui",
    "t3-code": "t3",
    unknown: "unknown",
  })[entrypoint];
const monitorText = PublicPrMonitor.match({
  requested: () => "requested by the publish; no monitor has reported yet",
  "not-started": () => "not started (`--no-monitor`)",
  started: () => "started",
});
/**
 * Render a version-two public provenance value as marker-bounded Markdown and JSON.
 *
 * **Details**
 *
 * The visible ledger and hidden JSON twin are derived from the same public
 * value, preserving a reviewable display without importing local state.
 *
 * **Example** (Render a public footer)
 *
 * ```ts
 * import { PublicAgent, PublicPrProvenance, renderPrProvenance } from "@beep/repo-cli/test/Yeet"
 * import * as O from "effect/Option"
 *
 * const provenance = PublicPrProvenance.make({
 *   schemaVersion: 2,
 *   pr: O.some(42),
 *   branch: "feat/yeet-pr-resume-footer",
 *   workspace: "beep-effect10",
 *   agents: [PublicAgent.make({
 *     harness: "codex",
 *     entrypoint: "codex-tui",
 *     hostHarness: O.none(),
 *     model: "gpt-6.3-astra",
 *     label: O.none(),
 *     workspace: O.some("beep-effect10"),
 *     role: "pushed",
 *   })],
 * })
 * console.log(renderPrProvenance(provenance).includes("bun run beep yeet resume 42")) // true
 * ```
 *
 * @param provenance - Public-safe payload already projected from local registry rows.
 * @returns Marker-bounded Markdown with a visible ledger and encoded JSON twin.
 * @category formatting
 * @since 0.0.0
 */
export const renderPrProvenance = (provenance: PublicPrProvenance): string => {
  const encoded = pipe(
    provenance,
    encodePublic,
    Result.getOrThrow,
    renderPrettyCommandJson,
    Str.trimEnd,
    escapeComment
  );
  const agents = pipe(
    provenance.agents,
    A.map((agent) => {
      const via = O.match(agent.hostHarness, { onNone: () => "", onSome: (host) => `, via \`${host}\`` });
      const label = O.match(agent.label, {
        onNone: () => "",
        onSome: (value) => ` · <code>${escapeHtml(value)}</code>`,
      });
      const workspace = O.match(agent.workspace, {
        onNone: () => "",
        onSome: (value) => ` · workspace <code>${escapeHtml(value)}</code>`,
      });
      return `  - \`${agent.harness}\` (${entrypointText(agent.entrypoint)}${via}) · \`${agent.model}\`${label}${workspace} · ${agent.role}`;
    }),
    A.join("\n")
  );
  const packets = pipe(
    provenance.packets ?? A.empty<PrProvenancePacket>(),
    A.map((packet) => `<code>${escapeHtml(packetPath(packet))}</code> (${A.join(packet.sources, ", ")})`),
    A.join(", ")
  );
  const otherPackets = provenance.otherPacketCount === undefined ? "" : ` and ${provenance.otherPacketCount} more`;
  const packetLine = Str.isEmpty(packets) ? "" : `- Active packets: ${packets}${otherPackets}\n`;
  const monitorLine =
    provenance.monitor === undefined ? "" : `- Readiness monitor: ${monitorText(provenance.monitor)}\n`;
  const resume = O.match(provenance.pr, {
    onNone: () => "",
    onSome: (pr) =>
      `\n\nResume the publishing agent from any beep-effect checkout on the publishing workstation:\n\n${renderResumeFence(pr)}`,
  });
  return `---\n\n<!-- yeet-provenance:start -->\n## Provenance\n\n- Workspace: <code>${escapeHtml(provenance.workspace)}</code>\n- Branch: <code>${escapeHtml(provenance.branch)}</code>\n${packetLine}${monitorLine}- Agents (newest first):\n${agents}${resume}\n\n<!-- yeet-provenance\n${encoded}\n-->\n<!-- yeet-provenance:end -->\n`;
};

/**
 * **Example** (Describe a footer range)
 *
 * ```ts
 * import { PrProvenanceFooterRange } from "@beep/repo-cli/test/Yeet"
 *
 * const range = PrProvenanceFooterRange.make({ start: 12, end: 48 })
 * console.log(range.end - range.start) // 36
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class PrProvenanceFooterRange extends S.Opaque<PrProvenanceFooterRange, { readonly brand: unique symbol }>()(
  S.Struct({ start: S.Int, end: S.Int }).pipe(
    $I.annoteSchema("PrProvenanceFooterRange", {
      description: "Character offsets bounding a replaceable provenance footer.",
    })
  )
) {}
const markerStart = "<!-- yeet-provenance:start -->";
const markerEnd = "<!-- yeet-provenance:end -->";
const legacyFooterPattern = /(?:\n|^)(?:---\n\n)?## Provenance\n[\s\S]*?<!-- yeet-provenance\n[\s\S]*?\n-->(?:\n|$)/u;
/**
 * Locate either the current marker pair or a replaceable legacy provenance block.
 *
 * **Example** (Locate a current footer)
 *
 * ```ts
 * import { parsePrProvenanceFooter } from "@beep/repo-cli/test/Yeet"
 * import * as O from "effect/Option"
 *
 * const body = "Intro\n\n<!-- yeet-provenance:start -->\nfooter\n<!-- yeet-provenance:end -->\n"
 * console.log(O.isSome(parsePrProvenanceFooter(body))) // true
 * ```
 *
 * @param body - Existing pull-request Markdown to inspect without interpreting footer JSON.
 * @returns The replaceable character range when a current or legacy footer is present.
 * @category parsing
 * @since 0.0.0
 */
export const parsePrProvenanceFooter = (body: string): O.Option<PrProvenanceFooterRange> => {
  const start = Str.indexOf(markerStart)(body);
  if (O.isSome(start)) {
    const endRelative = Str.indexOf(markerEnd)(Str.slice(start.value)(body));
    return O.map(endRelative, (offset) => {
      const prefix = Str.slice(0, start.value)(body);
      const rangeStart = Str.endsWith("---\n\n")(prefix) ? start.value - 5 : start.value;
      const markerEndOffset = start.value + offset + Str.length(markerEnd);
      const rangeEnd = Str.startsWith("\n")(Str.slice(markerEndOffset)(body)) ? markerEndOffset + 1 : markerEndOffset;
      return PrProvenanceFooterRange.make({ start: rangeStart, end: rangeEnd });
    });
  }
  return pipe(
    Str.match(legacyFooterPattern)(body),
    O.map((match) =>
      PrProvenanceFooterRange.make({ start: match.index ?? 0, end: (match.index ?? 0) + Str.length(match[0]) })
    )
  );
};
/**
 * Replace or append a rendered provenance footer without consuming prior footer JSON as state.
 *
 * **Gotchas**
 *
 * The existing body supplies splice framing only. Local registry rows remain the
 * authority for every value written into the next public footer.
 *
 * **Example** (Append a footer to an existing body)
 *
 * ```ts
 * import { splicePrProvenanceFooter } from "@beep/repo-cli/test/Yeet"
 *
 * const next = splicePrProvenanceFooter("Summary", "<!-- yeet-provenance:start -->\nfooter\n<!-- yeet-provenance:end -->\n")
 * console.log(next.startsWith("Summary\n\n<!-- yeet-provenance:start -->")) // true
 * ```
 *
 * @param body - Existing pull-request Markdown used only as splice framing.
 * @param rendered - Fully rendered public footer derived from current local state.
 * @returns The body with exactly one current provenance footer.
 * @category formatting
 * @since 0.0.0
 */
export const splicePrProvenanceFooter: {
  (body: string, rendered: string): string;
  (rendered: string): (body: string) => string;
} = dual(2, (body: string, rendered: string): string =>
  O.match(parsePrProvenanceFooter(body), {
    onNone: () => `${Str.trimEnd(body)}${Str.isEmpty(Str.trim(body)) ? "" : "\n\n"}${rendered}`,
    onSome: ({ start, end }) =>
      `${Str.trimEnd(Str.slice(0, start)(body))}${start === 0 ? "" : "\n\n"}${rendered}${Str.slice(end)(body)}`,
  })
);

/**
 * Remove a current or legacy provenance footer from pull-request Markdown.
 *
 * **Details**
 *
 * The text around the footer is kept as is, and trailing whitespace before
 * the footer is trimmed. A body without a footer comes back with only its
 * trailing whitespace trimmed.
 *
 * **Example** (Strip a footer)
 *
 * ```ts
 * import { stripPrProvenanceFooter } from "@beep/repo-cli/test/Yeet"
 *
 * const body = "Summary\n\n<!-- yeet-provenance:start -->\nfooter\n<!-- yeet-provenance:end -->\n"
 * console.log(stripPrProvenanceFooter(body)) // "Summary"
 * ```
 *
 * @param body - Pull-request Markdown that may carry a provenance footer.
 * @returns The body without its provenance footer.
 * @category formatting
 * @since 0.0.0
 */
export const stripPrProvenanceFooter = (body: string): string =>
  O.match(parsePrProvenanceFooter(body), {
    onNone: () => Str.trimEnd(body),
    onSome: ({ start, end }) => `${Str.trimEnd(Str.slice(0, start)(body))}${Str.slice(end)(body)}`,
  });

/**
 * Replace a pull-request body while keeping the provenance footer it carries.
 *
 * **Details**
 *
 * This is the body rewrite behind `yeet gh pr body`. The live footer is copied
 * as opaque text, never parsed into registry state, and spliced onto the new
 * body. A footer inside the new text is dropped first, because the local
 * registry is the only authority for footer content and a pasted footer is not
 * that. When the live body has no footer, the result has none either.
 *
 * **Example** (Keep the live footer)
 *
 * ```ts
 * import { replacePrBodyKeepingFooter } from "@beep/repo-cli/test/Yeet"
 *
 * const footer = "<!-- yeet-provenance:start -->\nfooter\n<!-- yeet-provenance:end -->\n"
 * const next = replacePrBodyKeepingFooter(`Old summary\n\n${footer}`, "New summary")
 * console.log(next === `New summary\n\n${footer}`) // true
 * ```
 *
 * @param previous - The pull request's live body, used for its footer only.
 * @param next - The replacement Markdown.
 * @returns The replacement body carrying the live footer, if there was one.
 * @category formatting
 * @since 0.0.0
 */
export const replacePrBodyKeepingFooter: {
  (previous: string, next: string): string;
  (next: string): (previous: string) => string;
} = dual(2, (previous: string, next: string): string => {
  const replacement = stripPrProvenanceFooter(next);
  return O.match(parsePrProvenanceFooter(previous), {
    onNone: () => replacement,
    onSome: ({ start, end }) => splicePrProvenanceFooter(replacement, Str.slice(start, end)(previous)),
  });
});

/**
 * @category models
 * @since 0.0.0
 */
export class ClaudeSessionIndex extends S.Opaque<ClaudeSessionIndex, { readonly brand: unique symbol }>()(
  S.Struct({
    pid: S.Int,
    sessionId: S.String,
    cwd: S.String,
    name: S.optionalKey(S.String),
    nameSource: S.optionalKey(S.String),
    entrypoint: S.optionalKey(S.String),
  }).pipe($I.annoteSchema("ClaudeSessionIndex", { description: "Boundary shape of a live Claude session index file." }))
) {}
const decodeClaudeIndex = S.decodeUnknownOption(S.fromJsonString(ClaudeSessionIndex));
/**
 * @category models
 * @since 0.0.0
 */
export class TranscriptRecord extends S.Opaque<TranscriptRecord, { readonly brand: unique symbol }>()(
  S.Struct({
    type: S.optionalKey(S.String),
    cwd: S.optionalKey(S.String),
    message: S.optionalKey(S.Struct({ model: S.optionalKey(S.String) })),
  }).pipe(
    $I.annoteSchema("TranscriptRecord", {
      description: "Narrow Claude transcript record used for provenance detection.",
    })
  )
) {}
const decodeTranscriptRecord = S.decodeUnknownOption(S.fromJsonString(TranscriptRecord));
/**
 * @category models
 * @since 0.0.0
 */
export class CodexSessionHeader extends S.Opaque<CodexSessionHeader, { readonly brand: unique symbol }>()(
  S.Struct({
    type: S.String,
    payload: S.Struct({ id: S.String, cwd: S.String }),
  }).pipe($I.annoteSchema("CodexSessionHeader", { description: "Narrow Codex rollout session header." }))
) {}
const decodeCodexHeader = S.decodeUnknownOption(S.fromJsonString(CodexSessionHeader));
/**
 * @category models
 * @since 0.0.0
 */
export class CodexTurnContext extends S.Opaque<CodexTurnContext, { readonly brand: unique symbol }>()(
  S.Struct({
    type: S.String,
    model: S.optionalKey(S.String),
  }).pipe(
    $I.annoteSchema("CodexTurnContext", { description: "Narrow Codex turn context used for active-model detection." })
  )
) {}
const decodeCodexTurnContext = S.decodeUnknownOption(S.fromJsonString(CodexTurnContext));
/**
 * @category models
 * @since 0.0.0
 */
export class ProvenanceDetectionEnvironment extends S.Opaque<
  ProvenanceDetectionEnvironment,
  { readonly brand: unique symbol }
>()(
  S.Struct({
    home: S.OptionFromNullOr(S.String),
    claudeId: S.OptionFromNullOr(S.String),
    claudePid: S.OptionFromNullOr(S.Int),
    configuredEntrypoint: S.OptionFromNullOr(S.String),
    hostSessionId: S.OptionFromNullOr(S.String),
    childSession: S.Boolean,
    companionTranscript: S.OptionFromNullOr(S.String),
    codexId: S.OptionFromNullOr(S.String),
  }).pipe(
    $I.annoteSchema("ProvenanceDetectionEnvironment", {
      description: "Decoded environment inputs used by local provenance detection.",
    })
  )
) {}
/**
 * @category models
 * @since 0.0.0
 */
export class ProvenanceSessionEvidence extends S.Opaque<ProvenanceSessionEvidence, { readonly brand: unique symbol }>()(
  S.Struct({
    sessionHome: S.OptionFromNullOr(PrProvenancePath),
    sessionHomeSource: PrProvenanceSessionHomeSource,
    entrypoint: PrProvenanceEntrypoint,
    sessionName: S.OptionFromNullOr(S.String),
    nameSource: PrProvenanceNameSource,
    model: PrProvenanceModel,
  }).pipe(
    $I.annoteSchema("ProvenanceSessionEvidence", {
      description: "Session metadata enriched from local transcript and live-index evidence.",
    })
  )
) {}
const optionalConfigString = (name: string): Effect.Effect<O.Option<string>> =>
  Config.option(Config.String(name)).pipe(Effect.orElseSucceed(O.none));
const readDetectionEnvironment = Effect.fn("PrProvenance.readDetectionEnvironment")(function* () {
  const [home, claudeId, claudePid, configuredEntrypoint, hostSessionId, childSession, companionTranscript, codexId] =
    yield* Effect.all(
      [
        optionalConfigString("HOME"),
        optionalConfigString("CLAUDE_CODE_SESSION_ID"),
        Config.option(Config.Number("CLAUDE_PID")).pipe(Effect.orElseSucceed(O.none)),
        optionalConfigString("CLAUDE_CODE_ENTRYPOINT"),
        optionalConfigString("CLAUDE_CODE_HOST_SESSION_ID"),
        Config.Boolean("CLAUDE_CODE_CHILD_SESSION").pipe(Config.withDefault(false)),
        optionalConfigString("CODEX_COMPANION_TRANSCRIPT_PATH"),
        optionalConfigString("CODEX_THREAD_ID"),
      ],
      { concurrency: 8 }
    );
  return ProvenanceDetectionEnvironment.make({
    home,
    claudeId,
    claudePid,
    configuredEntrypoint,
    hostSessionId,
    childSession,
    companionTranscript,
    codexId,
  });
});
const normalizeEntrypoint = (value: O.Option<string>, codex: boolean): PrProvenanceEntrypoint =>
  O.flatMap(value, decodePrProvenanceEntrypoint).pipe(O.getOrElse(() => (codex ? "codex-tui" : "unknown")));
const normalizeNameSource = (value: O.Option<string>): PrProvenanceNameSource => {
  const decoded = O.flatMap(value, decodePrProvenanceNameSource);
  return O.isSome(decoded) ? decoded.value : "unknown";
};
const normalizeModel = (value: O.Option<string>): PrProvenanceModel =>
  O.flatMap(value, decodePrProvenanceModel).pipe(O.getOrElse(() => "unknown"));
const labelFromBasename = (path: Path.Path, value: string): PrProvenanceLabel =>
  decodePrProvenanceLabelOption(path.basename(value)).pipe(O.getOrElse<PrProvenanceLabel>(() => "unknown"));
const readTranscript = Effect.fn("PrProvenance.readTranscript")(function* (transcriptPath: string) {
  const fs = yield* FileSystem.FileSystem;
  const content = yield* fs.readFileString(transcriptPath);
  const records = pipe(
    Str.split("\n")(content),
    A.filter(Str.isNonEmpty),
    A.map((line) => decodeTranscriptRecord(line)),
    A.getSomes
  );
  return {
    cwd: pipe(
      records,
      A.findFirst((record) => record.cwd !== undefined),
      O.flatMap((record) => O.fromUndefinedOr(record.cwd))
    ),
    model: pipe(
      records,
      A.filter((record) => record.type === "assistant"),
      A.map((record) => O.fromUndefinedOr(record.message?.model)),
      A.getSomes,
      A.last
    ),
  };
});
const findClaudeTranscript = Effect.fn("PrProvenance.findClaudeTranscript")(function* (home: string, id: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = path.join(home, ".claude", "projects");
  const names = yield* fs.readDirectory(root, { recursive: true });
  return pipe(
    names,
    A.findFirst((name) => Str.endsWith(`/${id}.jsonl`)(name) || name === `${id}.jsonl`),
    O.map((name) => path.join(root, name))
  );
});
const findCodexSession = Effect.fn("PrProvenance.findCodexSession")(function* (home: string, id: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = path.join(home, ".codex", "sessions");
  const names = yield* fs.readDirectory(root, { recursive: true });
  const match = yield* Effect.reduce(
    A.filter(names, Str.endsWith(".jsonl")),
    O.none<{ readonly cwd: string; readonly model: O.Option<PrProvenanceModel> }>,
    Effect.fnUntraced(function* (found, name) {
      if (O.isSome(found)) return found;
      const content = yield* fs.readFileString(path.join(root, name));
      const lines = Line.records(content);
      const header = pipe(
        lines,
        A.map((line) => decodeCodexHeader(line)),
        A.getSomes,
        A.findFirst((candidate) => candidate.type === "session_meta" && candidate.payload.id === id)
      );
      return O.map(header, (selected) => ({
        cwd: selected.payload.cwd,
        model: pipe(
          lines,
          A.map((line) => decodeCodexTurnContext(line)),
          A.getSomes,
          A.filter((record) => record.type === "turn_context"),
          A.map((record) => O.fromUndefinedOr(record.model)),
          A.getSomes,
          A.map((model) => decodePrProvenanceModelOption(model)),
          A.getSomes,
          A.last
        ),
      }));
    })
  );
  return match;
});
const detectGitPaths = Effect.fn("PrProvenance.detectGitPaths")(function* (cwd: string) {
  const path = yield* Path.Path;
  const git = yield* Git;
  // `commonDir` is absolute, so the clone no longer depends on resolving git's cwd-relative answer
  // against the checkout root (W7a Y38, SPEC D-18).
  const [common, checkout] = yield* Effect.all(
    [
      git.commonDir(cwd).pipe(Effect.mapError(adaptGitKitError(GitCommand.commonDir(), yeetGitOutputErrorAdapter))),
      git.repoRoot(cwd).pipe(Effect.mapError(adaptGitKitError(GitCommand.repoRoot(), yeetGitOutputErrorAdapter))),
    ],
    { concurrency: 2 }
  );
  const checkoutPath = path.resolve(Str.trim(checkout));
  const clonePath = path.dirname(path.resolve(checkoutPath, Str.trim(common)));
  return {
    clonePath,
    checkoutPath,
    worktreePath: checkoutPath === clonePath ? O.none<string>() : O.some(checkoutPath),
  };
});
/**
 * Read the exact Codex thread identity without inferring a session from ambient markers.
 *
 * **Example** (Inspect the detection effect)
 *
 * ```ts
 * import { detectCodexEnvironment } from "@beep/repo-cli/test/Yeet"
 * import * as Effect from "effect/Effect";
 * console.log(Effect.isEffect(detectCodexEnvironment)) // true
 * ```
 *
 * @returns Whether an exact thread id exists together with its optional value.
 * @category detection
 * @since 0.0.0
 */
export const detectCodexEnvironment = Config.option(Config.String("CODEX_THREAD_ID")).pipe(
  Effect.map((threadId) => [O.isSome(threadId), threadId] as const)
);
const classifyHarness = (environment: ProvenanceDetectionEnvironment): PrProvenanceHarness =>
  O.isSome(environment.codexId) ? "codex" : O.isSome(environment.claudeId) ? "claude-code" : "unknown";
const defaultSessionEvidence = (
  checkoutPath: string,
  entrypoint: PrProvenanceEntrypoint = "unknown"
): ProvenanceSessionEvidence =>
  ProvenanceSessionEvidence.make({
    sessionHome: O.some(checkoutPath),
    sessionHomeSource: "checkout",
    entrypoint,
    sessionName: O.none(),
    nameSource: "unknown",
    model: "unknown",
  });
const readCodexEvidence = Effect.fn("PrProvenance.readCodexEvidence")(function* (
  environment: ProvenanceDetectionEnvironment,
  checkoutPath: string
) {
  const fallback = defaultSessionEvidence(checkoutPath, O.isSome(environment.claudeId) ? "codex-exec" : "codex-tui");
  const coordinates = O.all({ home: environment.home, codexId: environment.codexId });
  if (O.isNone(coordinates)) return fallback;
  const session = yield* findCodexSession(coordinates.value.home, coordinates.value.codexId).pipe(
    Effect.orElseSucceed(O.none<{ readonly cwd: string; readonly model: O.Option<string> }>)
  );
  return O.map(session, (record) =>
    ProvenanceSessionEvidence.make({
      ...fallback,
      sessionHome: O.some(record.cwd),
      sessionHomeSource: "transcript",
      model: normalizeModel(record.model),
    })
  ).pipe(O.getOrElse(() => fallback));
});
const readClaudeTranscriptEvidence = Effect.fn("PrProvenance.readClaudeTranscriptEvidence")(function* (
  environment: ProvenanceDetectionEnvironment
) {
  const coordinates = O.all({ home: environment.home, claudeId: environment.claudeId });
  if (O.isNone(coordinates)) return O.none<{ readonly cwd: O.Option<string>; readonly model: O.Option<string> }>();
  const transcriptPath = yield* O.match(environment.companionTranscript, {
    onNone: () =>
      findClaudeTranscript(coordinates.value.home, coordinates.value.claudeId).pipe(Effect.orElseSucceed(O.none)),
    onSome: Effect.succeedSome,
  });
  return yield* O.match(transcriptPath, {
    onNone: () => Effect.succeedNone,
    onSome: (path) => readTranscript(path).pipe(Effect.option),
  });
});
const readClaudeIndexEvidence = Effect.fn("PrProvenance.readClaudeIndexEvidence")(function* (
  environment: ProvenanceDetectionEnvironment
) {
  const coordinates = O.all({
    home: environment.home,
    claudeId: environment.claudeId,
    claudePid: environment.claudePid,
  });
  if (O.isNone(coordinates)) return O.none<ClaudeSessionIndex>();
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const indexPath = path.join(coordinates.value.home, ".claude", "sessions", `${coordinates.value.claudePid}.json`);
  return yield* fs
    .readFileString(indexPath)
    .pipe(
      Effect.map(decodeClaudeIndex),
      Effect.map(O.filter((index) => index.sessionId === coordinates.value.claudeId)),
      Effect.orElseSucceed(O.none)
    );
});
const readClaudeEvidence = Effect.fn("PrProvenance.readClaudeEvidence")(function* (
  environment: ProvenanceDetectionEnvironment,
  checkoutPath: string
) {
  const [transcript, index] = yield* Effect.all(
    [readClaudeTranscriptEvidence(environment), readClaudeIndexEvidence(environment)],
    { concurrency: 2 }
  );
  const transcriptHome = O.flatMap(transcript, (record) => record.cwd);
  const indexHome = O.map(index, (record) => record.cwd);
  const sessionHome = O.orElse(transcriptHome, () => O.orElse(indexHome, () => O.some(checkoutPath)));
  const sessionHomeSource: PrProvenanceSessionHomeSource = O.isSome(transcriptHome)
    ? "transcript"
    : O.isSome(indexHome)
      ? "index"
      : "checkout";
  return ProvenanceSessionEvidence.make({
    sessionHome,
    sessionHomeSource,
    entrypoint: pipe(
      index,
      O.map((record) => normalizeEntrypoint(O.fromUndefinedOr(record.entrypoint), false)),
      O.getOrElse(() => normalizeEntrypoint(environment.configuredEntrypoint, false))
    ),
    sessionName: O.flatMap(index, (record) => O.fromUndefinedOr(record.name)),
    nameSource: pipe(
      index,
      O.map((record) => normalizeNameSource(O.fromUndefinedOr(record.nameSource))),
      O.getOrElse<PrProvenanceNameSource>(() => "unknown")
    ),
    model: pipe(
      transcript,
      O.flatMap((record) => record.model),
      normalizeModel
    ),
  });
});
const readSessionEvidence = Effect.fn("PrProvenance.readSessionEvidence")(function* (
  harness: PrProvenanceHarness,
  environment: ProvenanceDetectionEnvironment,
  checkoutPath: string
) {
  if (harness === "codex") return yield* readCodexEvidence(environment, checkoutPath);
  if (harness === "claude-code") return yield* readClaudeEvidence(environment, checkoutPath);
  return defaultSessionEvidence(checkoutPath, normalizeEntrypoint(environment.configuredEntrypoint, false));
});
const detectSessionWorkspace = Effect.fn("PrProvenance.detectSessionWorkspace")(function* (
  path: Path.Path,
  sessionHome: O.Option<string>,
  workspace: PrProvenanceLabel
) {
  const labelEquivalence = S.toEquivalence(PrProvenanceLabel);
  return yield* pipe(
    sessionHome,
    O.map((resolvedHome) =>
      detectGitPaths(resolvedHome).pipe(
        Effect.map(({ clonePath }) => labelFromBasename(path, clonePath)),
        Effect.map((label) => (labelEquivalence(label, workspace) ? O.none<PrProvenanceLabel>() : O.some(label))),
        Effect.catchCause(() => Effect.succeedNone)
      )
    ),
    O.getOrElse(() => Effect.succeedNone)
  );
});
/**
 * Detect workstation-local harness provenance from already-resolved Git paths.
 *
 * **Details**
 *
 * Exact Codex or Claude identifiers select transcript and live-index evidence;
 * absent or unreadable evidence falls back to the supplied checkout paths.
 *
 * **Example** (Build a path-bounded detection)
 *
 * ```ts
 * import { detectPrProvenanceFromPaths } from "@beep/repo-cli/test/Yeet"
 * import * as Effect from "effect/Effect";
 * import * as O from "effect/Option"
 *
 * const detection = detectPrProvenanceFromPaths(
 *   "/src/beep-effect",
 *   "/worktrees/beep-effect10",
 *   O.some("/worktrees/beep-effect10"),
 *   "feat/yeet-pr-resume-footer",
 * )
 * console.log(Effect.isEffect(detection)) // true
 * ```
 *
 * @param clonePath - Absolute path to the repository's main clone.
 * @param checkoutPath - Absolute path to the checkout running Yeet.
 * @param worktreePath - Linked-worktree path when the checkout differs from the main clone.
 * @param branch - Git-valid branch associated with the detected session.
 * @returns Local provenance assembled from exact harness evidence and bounded fallbacks.
 * @category detection
 * @since 0.0.0
 */
export const detectPrProvenanceFromPaths = Effect.fn("PrProvenance.detectFromPaths")(function* (
  clonePath: string,
  checkoutPath: string,
  worktreePath: O.Option<string>,
  branch: string
) {
  const path = yield* Path.Path;
  const environment = yield* readDetectionEnvironment();
  const harness = classifyHarness(environment);
  const git = yield* Git;
  const workspaceOverride = yield* git
    .configGet(checkoutPath, "beep.workspace.label")
    .pipe(
      Effect.map(O.map(Str.trim)),
      Effect.orElseSucceed(O.none<string>),
      Effect.map(O.flatMap(decodePrProvenanceLabel))
    );
  const workspace = O.getOrElse(workspaceOverride, () => labelFromBasename(path, clonePath));
  const evidence = yield* readSessionEvidence(harness, environment, checkoutPath);
  const sessionWorkspace = yield* detectSessionWorkspace(path, evidence.sessionHome, workspace);
  return PrProvenance.make({
    branch,
    harness,
    hostHarness: harness === "codex" && O.isSome(environment.claudeId) ? O.some("claude-code") : O.none(),
    sessionId: harness === "codex" ? environment.codexId : environment.claudeId,
    hostSessionId: environment.hostSessionId,
    ...evidence,
    clonePath,
    checkoutPath,
    worktreePath,
    workspace,
    sessionWorkspace,
    childSession: environment.childSession,
  });
});

const fallbackHarness = (codexId: O.Option<string>, claudeId: O.Option<string>): PrProvenanceHarness =>
  O.isSome(codexId) ? "codex" : O.isSome(claudeId) ? "claude-code" : "unknown";
const fallbackHostHarness = (codexId: O.Option<string>, claudeId: O.Option<string>): O.Option<PrProvenanceHarness> =>
  O.isSome(codexId) && O.isSome(claudeId) ? O.some("claude-code") : O.none();
const fallbackSessionId = (codexId: O.Option<string>, claudeId: O.Option<string>): O.Option<string> =>
  O.isSome(codexId) ? codexId : claudeId;
const fallbackEntrypoint = (codexId: O.Option<string>, claudeId: O.Option<string>): PrProvenanceEntrypoint =>
  O.isSome(codexId) ? (O.isSome(claudeId) ? "codex-exec" : "codex-tui") : "unknown";
const makeFallbackProvenance = (
  path: Path.Path,
  cwd: string,
  branch: string,
  codexId: O.Option<string>,
  claudeId: O.Option<string>,
  hostSessionId: O.Option<string>
): PrProvenance => {
  const fallbackPath = path.resolve(cwd);
  return PrProvenance.make({
    branch,
    harness: fallbackHarness(codexId, claudeId),
    hostHarness: fallbackHostHarness(codexId, claudeId),
    sessionId: fallbackSessionId(codexId, claudeId),
    hostSessionId,
    sessionHome: O.some(fallbackPath),
    sessionHomeSource: "checkout",
    entrypoint: fallbackEntrypoint(codexId, claudeId),
    sessionName: O.none(),
    nameSource: "unknown",
    model: "unknown",
    clonePath: fallbackPath,
    checkoutPath: fallbackPath,
    worktreePath: O.none(),
    workspace: labelFromBasename(path, fallbackPath),
    sessionWorkspace: O.none(),
    childSession: false,
  });
};
/**
 * Service contract for detecting local provenance within one checkout boundary.
 *
 * **Example** (Build a service-aware operation)
 *
 * ```ts
 * import type { PrProvenanceServiceShape } from "@beep/repo-cli/test/Yeet"
 *
 * const detectForBranch = (service: PrProvenanceServiceShape) =>
 *   service.detect("/worktrees/beep-effect10", "feat/yeet-pr-resume-footer")
 * console.log(detectForBranch.length) // 1
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export interface PrProvenanceServiceShape {
  readonly detect: (cwd: string, branch: string) => Effect.Effect<PrProvenance>;
}
/**
 * Context service tag providing bounded workstation-local provenance detection.
 *
 * **Example** (Request the detector from Effect context)
 *
 * ```ts
 * import { PrProvenanceService } from "@beep/repo-cli/test/Yeet"
 * import * as Effect from "effect/Effect";
 * const program = Effect.gen(function* () {
 *   const service = yield* PrProvenanceService
 *   return yield* service.detect("/worktrees/beep-effect10", "feat/resume")
 * })
 * console.log(Effect.isEffect(program)) // true
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export class PrProvenanceService extends Context.Service<PrProvenanceService, PrProvenanceServiceShape>()(
  $I`PrProvenanceService`
) {}
type Requirements =
  | FileSystem.FileSystem
  | Path.Path
  | Digest.Digest
  | SecureRandom.SecureRandom
  | ChildProcessSpawner.ChildProcessSpawner
  | Git;
/**
 * Construct the live provenance detector with captured platform requirements.
 *
 * **Example** (Build the live service effect)
 *
 * ```ts
 * import { makePrProvenanceServiceLive } from "@beep/repo-cli/test/Yeet"
 * import * as Effect from "effect/Effect";
 * console.log(Effect.isEffect(makePrProvenanceServiceLive())) // true
 * ```
 *
 * @category constructors
 * @since 0.0.0
 */
export const makePrProvenanceServiceLive = Effect.fn("PrProvenanceService.make")(function* () {
  const path = yield* Path.Path;
  const context = yield* Effect.context<Requirements>();
  return PrProvenanceService.of({
    detect: Effect.fn("PrProvenanceService.detect")(function* (cwd, branch) {
      const [codexId, claudeId, hostSessionId] = yield* Effect.all(
        [
          optionalConfigString("CODEX_THREAD_ID"),
          optionalConfigString("CLAUDE_CODE_SESSION_ID"),
          optionalConfigString("CLAUDE_CODE_HOST_SESSION_ID"),
        ],
        { concurrency: 3 }
      );
      const fallback = makeFallbackProvenance(path, cwd, branch, codexId, claudeId, hostSessionId);
      return yield* detectGitPaths(cwd).pipe(
        Effect.flatMap(({ clonePath, checkoutPath, worktreePath }) =>
          detectPrProvenanceFromPaths(clonePath, checkoutPath, worktreePath, branch)
        ),
        Effect.provide(context),
        Effect.timeoutOrElse({ duration: "2 seconds", orElse: () => Effect.succeed(fallback) }),
        Effect.catchCause(() => Effect.succeed(fallback))
      );
    }),
  });
});
