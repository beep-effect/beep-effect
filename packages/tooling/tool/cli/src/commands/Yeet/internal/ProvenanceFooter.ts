/**
 * Registry-backed construction and non-fatal stamping of public PR provenance.
 *
 * **Gotchas**
 *
 * The current PR body is splice framing, never provenance authority. Footer
 * content is rebuilt solely from workstation-local registry rows.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { Git } from "@beep/git/Git";
import { GitCommand } from "@beep/git/GitCommand";
import { GitHubClient } from "@beep/github/GitHubClient";
import { GraphQLDocument } from "@beep/github/GraphQL";
import { $RepoCliId } from "@beep/identity/packages";
import { writeContainedFileString } from "@beep/repo-cli-kit/cli/FsGuards";
import { LiteralKit } from "@beep/schema";
import { thunkTrue } from "@beep/utils";
import * as O from "@beep/utils/Option";
import * as A from "effect/Array";
import * as Cause from "effect/Cause";
import * as Console from "effect/Console";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import { pipe } from "effect/Function";
import * as HashSet from "effect/HashSet";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { GithubRest } from "../../../internal/github/index.ts";
import { adaptGitKitError } from "../../../internal/repo-run/index.ts";
import { checkoutRepositoryFromRemoteUrl } from "../../../internal/state/WorkstationState.ts";
import { YeetCommandError } from "../Yeet.errors.ts";
import { runArtifactPathForContext, runIdForContext, writeTextFile } from "./ArtifactPaths.ts";
import { yeetGitOutputErrorAdapter } from "./GitErrorAdapter.ts";
import { detectActivePackets } from "./PacketProvenance.ts";
import {
  makePrProvenanceServiceLive,
  PrRepository,
  PrSessionRecord,
  renderPrProvenance,
  splicePrProvenanceFooter,
  stripPrProvenanceFooter,
  toPublicPrProvenance,
} from "./Provenance.ts";
import { makePrSessionRegistryLive } from "./PrSessionRegistry.ts";
import type { DomainError } from "@beep/repo-utils";
import type * as Digest from "effect/crypto/Digest";
import type * as SecureRandom from "effect/crypto/SecureRandom";
import type * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import type { RepoRunContext } from "../../../internal/repo-run/index.ts";
import type { PrNumber, PrProvenanceRole, PrPublishMonitor } from "./Provenance.ts";
import type { PrSessionRegistryShape } from "./PrSessionRegistry.ts";

const $I = $RepoCliId.create("commands/Yeet/internal/ProvenanceFooter");

// The footer reads and writes the PR body through these two services and nothing else.
type ProvenanceGithubServices = GithubRest | GitHubClient;
const repositoryPattern = /github\.com[/:]([^/]+)\/([^/]+?)(?:\.git)?$/u;

// One `git config --get <key>` read through `@beep/git`: `None` when the key is unset, trimmed otherwise.
const readGitConfig = (cwd: string, key: string) =>
  Git.use((git) => git.configGet(cwd, key)).pipe(Effect.provideServiceEffect(Git, Git.make));

/**
 * Stamp outcomes that do not confirm the expected footer on the pull request.
 *
 * **Details**
 *
 * `skipped` means the stamp stopped before it could confirm anything: no
 * registry rows, no session record, or a GitHub call failed, which can happen
 * after a write has already gone out. `yielded` means contention outlasted the
 * reconcile bound, and `drifted` means the post-write readback did not match
 * what was written: either the non-footer body changed or the expected footer
 * is missing. None of them proves the footer absent; all of them mean the
 * stamp could not vouch for it, so the publish lane fails.
 *
 * **Example** (Classify a stamp status)
 *
 * ```ts
 * import { ProvenanceStampFailureStatus } from "@beep/repo-cli/test/Yeet"
 * import * as S from "effect/Schema"
 *
 * console.log(S.is(ProvenanceStampFailureStatus)("drifted")) // true
 * console.log(S.is(ProvenanceStampFailureStatus)("preserved")) // false
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const ProvenanceStampFailureStatus = LiteralKit(["skipped", "drifted", "yielded", "failed"]).pipe(
  $I.annoteSchema("ProvenanceStampFailureStatus", {
    description: "Provenance stamp statuses that could not confirm the footer: skipped, drifted, yielded, or failed.",
  })
);

/**
 * Every outcome a provenance footer stamp can report.
 *
 * **Details**
 *
 * `current` means nothing needed writing and `preserved` means the footer
 * landed while keeping a concurrent body edit, so both are successes. The
 * remaining statuses are the failure family in {@link ProvenanceStampFailureStatus}.
 *
 * **Example** (Read the literal list)
 *
 * ```ts
 * import { ProvenanceStampStatus } from "@beep/repo-cli/test/Yeet"
 * import * as S from "effect/Schema"
 *
 * console.log(S.is(ProvenanceStampStatus)("preserved")) // true
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export const ProvenanceStampStatus = LiteralKit([
  "current",
  "preserved",
  "skipped",
  "drifted",
  "yielded",
  "failed",
]).pipe(
  $I.annoteSchema("ProvenanceStampStatus", {
    description: "Outcome of one provenance footer stamp attempt on a pull request.",
  })
);

/**
 * Typed result of one provenance footer stamp: a status plus the human-readable line already logged.
 *
 * **Example** (Build a preserved outcome)
 *
 * ```ts
 * import { ProvenanceStampOutcome } from "@beep/repo-cli/test/Yeet"
 *
 * const outcome = ProvenanceStampOutcome.make({
 *   status: "preserved",
 *   message: "[yeet] provenance footer for PR #42 preserved a concurrent body edit by bob",
 * })
 * console.log(outcome.status) // "preserved"
 * ```
 *
 * @category schemas
 * @since 0.0.0
 */
export class ProvenanceStampOutcome extends S.Opaque<ProvenanceStampOutcome, { readonly brand: unique symbol }>()(
  S.Struct({
    status: ProvenanceStampStatus,
    message: S.String,
  }).pipe(
    $I.annoteSchema("ProvenanceStampOutcome", {
      description: "Status and logged message of one provenance footer stamp attempt.",
    })
  )
) {}

const isProvenanceStampFailureStatus = S.is(ProvenanceStampFailureStatus);

/**
 * Decide whether a stamp outcome should count as a failed publish lane.
 *
 * **Example** (Only the failure family fails the lane)
 *
 * ```ts
 * import { isProvenanceStampFailure, ProvenanceStampOutcome } from "@beep/repo-cli/test/Yeet"
 *
 * const preserved = ProvenanceStampOutcome.make({ status: "preserved", message: "kept a bot edit" })
 * const drifted = ProvenanceStampOutcome.make({ status: "drifted", message: "body drifted" })
 * console.log(isProvenanceStampFailure(preserved)) // false
 * console.log(isProvenanceStampFailure(drifted)) // true
 * ```
 *
 * @param outcome - Stamp outcome returned by {@link ensureProvenanceFooter}.
 * @returns `true` when the status is in {@link ProvenanceStampFailureStatus}.
 * @category schemas
 * @since 0.0.0
 */
export const isProvenanceStampFailure = (outcome: ProvenanceStampOutcome): boolean =>
  isProvenanceStampFailureStatus(outcome.status);

const skippedStamp = (message: string): ProvenanceStampOutcome =>
  ProvenanceStampOutcome.make({ status: "skipped", message });

const currentStamp = (prNumber: PrNumber): ProvenanceStampOutcome =>
  ProvenanceStampOutcome.make({ status: "current", message: `provenance footer current for PR #${prNumber}` });

// The REST pull request read carries `updated_at`; any body edit bumps it, so
// it is a sound inclusive baseline: an edit that lands after this snapshot is
// timestamped at or after it, and the snapshot's own body is already a known
// body for the reconcile.
interface PrBodySnapshot {
  readonly body: string;
  readonly updatedAt: DateTime.Utc;
}

/**
 * One full pull-request body revision from GitHub's user-content edit history.
 *
 * **Details**
 *
 * GitHub names the full-body field `diff`; the decoded model calls it `body`
 * so downstream race recovery cannot mistake it for a unified patch.
 *
 * **Example** (Describe a pull-request body revision)
 *
 * ```ts
 * import { PrBodyEdit } from "@beep/repo-cli/test/Yeet"
 * import * as DateTime from "effect/DateTime";
 * import * as O from "effect/Option"
 *
 * const edit = PrBodyEdit.make({
 *   body: "Updated summary",
 *   editedAt: DateTime.makeUnsafe("2026-09-03T12:00:00Z"),
 *   editor: O.some("octocat"),
 * })
 * console.log(edit.body) // Updated summary
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class PrBodyEdit extends S.Opaque<PrBodyEdit, { readonly brand: unique symbol }>()(
  S.Struct({
    editedAt: S.DateTimeUtcFromString,
    editor: S.OptionFromNullOr(S.String),
    body: S.String,
  }).pipe(
    $I.annoteSchema("PrBodyEdit", {
      description: "A timestamped full pull-request body revision and its optional editor.",
    })
  )
) {}

/**
 * @category models
 * @since 0.0.0
 */
export class GhPrBodyEditNode extends S.Opaque<GhPrBodyEditNode, { readonly brand: unique symbol }>()(
  S.Struct({
    editedAt: S.DateTimeUtcFromString,
    editor: S.NullOr(S.Struct({ login: S.String })),
    diff: S.String,
  }).pipe($I.annoteSchema("GhPrBodyEditNode", { description: "Raw GitHub pull-request user-content edit node." }))
) {}

/**
 * @category models
 * @since 0.0.0
 */
export class GhPrBodyEditsDocument extends S.Opaque<GhPrBodyEditsDocument, { readonly brand: unique symbol }>()(
  S.Struct({
    repository: S.Struct({
      pullRequest: S.Struct({ userContentEdits: S.Struct({ nodes: S.Array(GhPrBodyEditNode) }) }),
    }),
  }).pipe(
    $I.annoteSchema("GhPrBodyEditsDocument", {
      description: "The data of the GitHub GraphQL read of a pull request's recent body edits.",
    })
  )
) {}

const encodeRecord = S.encodeEffect(S.fromJsonString(PrSessionRecord));

// The pull request reads and the body write go over REST (`gh pr view|edit` spend
// the shared GraphQL budget and failed the stamp whenever it ran dry). Only the
// body-edit history is GraphQL-only; see readPrBodyEditsOrNone.
const prBodyEdits = GraphQLDocument.make({
  name: "pullRequestBodyEdits",
  document:
    "query($owner:String!,$name:String!,$number:Int!){repository(owner:$owner,name:$name){pullRequest(number:$number){userContentEdits(last:5){nodes{editedAt editor{login} diff}}}}}",
  response: GhPrBodyEditsDocument,
})<{ readonly owner: string; readonly name: string; readonly number: number }>();

// A failed GitHub read or write, carrying the kit's message (operation, HTTP
// status and reason) where the capture carried gh's output and exit code.
const githubBodyFailure = (error: { readonly message: string }): YeetCommandError =>
  YeetCommandError.make({ message: error.message, exitCode: 1, cause: error });

const readPrBodySnapshot = Effect.fn("ProvenanceFooter.readPrBodySnapshot")(function* (
  prNumber: PrNumber
): Effect.fn.Return<PrBodySnapshot, YeetCommandError, ProvenanceGithubServices> {
  const pull = yield* GithubRest.use((rest) => rest.pullRequest(prNumber)).pipe(Effect.mapError(githubBodyFailure));
  return { body: pull.body, updatedAt: pull.updatedAt };
});

const readPrBodyEdits = Effect.fn("ProvenanceFooter.readPrBodyEdits")(function* (
  repository: PrRepository,
  prNumber: PrNumber
) {
  const document = yield* GitHubClient.use((client) =>
    client.graphql(prBodyEdits, { owner: repository.owner, name: repository.name, number: prNumber })
  ).pipe(Effect.mapError(githubBodyFailure));
  return A.map(document.repository.pullRequest.userContentEdits.nodes, (edit) =>
    PrBodyEdit.make({
      body: edit.diff,
      editedAt: edit.editedAt,
      editor: pipe(
        O.fromNullishOr(edit.editor),
        O.map((editor) => editor.login)
      ),
    })
  );
});

// The edit history only sharpens race detection; the REST readback in
// verifyReconciledBody still catches a body that drifted. A spent GraphQL budget
// must not fail or skip the stamp, so a failed history read is an empty one.
const readPrBodyEditsOrNone = (repository: PrRepository, prNumber: PrNumber) =>
  readPrBodyEdits(repository, prNumber).pipe(
    Effect.catch((error) =>
      Console.warn(
        `[yeet] could not read the body-edit history of PR #${prNumber} over GraphQL (${Str.trim(error.message)}); verifying the provenance footer by REST readback only`
      ).pipe(Effect.as(A.empty<PrBodyEdit>()))
    )
  );

const prBodyEditOrder = Order.mapInput(DateTime.Order, (edit: PrBodyEdit) => edit.editedAt);
const editedAtOrAfter = Order.isGreaterThanOrEqualTo(DateTime.Order);

// Every body this stamp wrote or spliced from is known; any other body at or
// after the baseline is a concurrent edit that must be re-spliced, whether it
// landed before or after the stamp's own write. The baseline is inclusive
// because GitHub records edit times at second resolution, so an edit in the
// same second as the baseline is still foreign.
const newestUnknownEditSince = (
  edits: ReadonlyArray<PrBodyEdit>,
  baseline: DateTime.Utc,
  knownBodies: HashSet.HashSet<string>
): O.Option<PrBodyEdit> =>
  pipe(
    edits,
    A.filter((edit) => editedAtOrAfter(edit.editedAt, baseline) && !HashSet.has(knownBodies, edit.body)),
    A.sort(prBodyEditOrder),
    A.last
  );

const bodyEditorLabel = (edit: PrBodyEdit): string => O.getOrElse(edit.editor, () => "an unknown editor");

const maxReconcileRounds = 3;

// The body is first written to the run artifacts as the record of the stamp, then
// sent to GitHub in one PATCH that is never retried.
const writePrBody = Effect.fn("ProvenanceFooter.writePrBody")(function* (
  prNumber: PrNumber,
  bodyPath: string,
  body: string
) {
  yield* writeTextFile(bodyPath, body);
  yield* GithubRest.use((rest) => rest.updatePullRequest(prNumber, { body })).pipe(
    Effect.mapError(githubBodyFailure),
    Effect.asVoid
  );
});

type ReconcileRequirements = Digest.Digest | FileSystem.FileSystem | Path.Path | ProvenanceGithubServices;

const yieldToConcurrentEdit = Effect.fn("ProvenanceFooter.yieldToConcurrentEdit")(function* (
  prNumber: PrNumber,
  bodyPath: string,
  writtenBody: string,
  foreign: PrBodyEdit
): Effect.fn.Return<
  ProvenanceStampOutcome,
  DomainError | S.SchemaError | YeetCommandError,
  ReconcileRequirements | SecureRandom.SecureRandom
> {
  const finalReadback = yield* readPrBody(prNumber);
  const restoring = Str.Equivalence(finalReadback, writtenBody);
  if (restoring) {
    yield* writePrBody(prNumber, bodyPath, foreign.body);
  }
  const outcome = restoring
    ? `restored the concurrent body edit by ${bodyEditorLabel(foreign)} that its last write had overtaken`
    : `left the newer concurrent body edit by ${bodyEditorLabel(foreign)} in place`;
  const warning = `[yeet] provenance footer for PR #${prNumber} yielded after ${maxReconcileRounds} reconcile rounds and ${outcome}; the next yeet monitor re-asserts the footer`;
  yield* Console.warn(warning);
  return ProvenanceStampOutcome.make({ status: "yielded", message: warning });
});

const verifyReconciledBody = Effect.fn("ProvenanceFooter.verifyReconciledBody")(function* (
  prNumber: PrNumber,
  rendered: string,
  sourceBody: string,
  preservedForeign: O.Option<PrBodyEdit>
): Effect.fn.Return<
  ProvenanceStampOutcome,
  DomainError | S.SchemaError | YeetCommandError,
  ReconcileRequirements | SecureRandom.SecureRandom
> {
  const readback = yield* readPrBody(prNumber);
  const bodyDrifted = !Str.Equivalence(stripPrProvenanceFooter(readback), stripPrProvenanceFooter(sourceBody));
  const footerMissing = !Str.Equivalence(splicePrProvenanceFooter(readback, rendered), readback);
  const outcome = bodyDrifted
    ? ProvenanceStampOutcome.make({
        status: "drifted",
        message: O.isSome(preservedForeign)
          ? `[yeet] provenance footer repair for PR #${prNumber} did not preserve the expected concurrent body; leaving the latest body unchanged`
          : `[yeet] provenance footer for PR #${prNumber} may have overwritten a concurrent body edit; leaving the latest body unchanged`,
      })
    : footerMissing
      ? ProvenanceStampOutcome.make({
          status: "drifted",
          message: `[yeet] provenance footer for PR #${prNumber} is not on the latest body after the stamp; leaving the latest body unchanged`,
        })
      : O.match(preservedForeign, {
          onNone: () => currentStamp(prNumber),
          onSome: (edit) =>
            ProvenanceStampOutcome.make({
              status: "preserved",
              message: `[yeet] provenance footer for PR #${prNumber} preserved a concurrent body edit by ${bodyEditorLabel(edit)}`,
            }),
        });
  if (outcome.status !== "current") yield* Console.warn(outcome.message);
  return outcome;
});

const reconcilePrBodyAfterWrite = Effect.fn("ProvenanceFooter.reconcileAfterWrite")(function* (
  repository: PrRepository,
  prNumber: PrNumber,
  bodyPath: string,
  rendered: string,
  sourceBody: string,
  baseline: DateTime.Utc,
  round: number,
  knownBodies: HashSet.HashSet<string>,
  preservedForeign: O.Option<PrBodyEdit>
): Effect.fn.Return<
  ProvenanceStampOutcome,
  DomainError | S.SchemaError | YeetCommandError,
  ReconcileRequirements | SecureRandom.SecureRandom
> {
  const writtenBody = splicePrProvenanceFooter(sourceBody, rendered);
  const known = pipe(knownBodies, HashSet.add(sourceBody), HashSet.add(writtenBody));
  yield* writePrBody(prNumber, bodyPath, writtenBody);
  const edits = yield* readPrBodyEditsOrNone(repository, prNumber);
  const foreign = newestUnknownEditSince(edits, baseline, known);
  if (O.isNone(foreign)) {
    return yield* verifyReconciledBody(prNumber, rendered, sourceBody, preservedForeign);
  }
  if (round >= maxReconcileRounds) {
    return yield* yieldToConcurrentEdit(prNumber, bodyPath, writtenBody, foreign.value);
  }
  return yield* reconcilePrBodyAfterWrite(
    repository,
    prNumber,
    bodyPath,
    rendered,
    foreign.value.body,
    foreign.value.editedAt,
    round + 1,
    known,
    foreign
  );
});

const readPrBody = Effect.fn("ProvenanceFooter.readPrBody")(function* (
  prNumber: PrNumber
): Effect.fn.Return<string, YeetCommandError, ProvenanceGithubServices> {
  const pull = yield* GithubRest.use((rest) => rest.pullRequest(prNumber)).pipe(Effect.mapError(githubBodyFailure));
  return pull.body;
});

/**
 * Independent persistence outcomes for a locally detected PR session row.
 *
 * **Example** (Describe a partial persistence result)
 *
 * ```ts
 * import { PrRepository, PrSessionRecordingResult } from "@beep/repo-cli/test/Yeet"
 *
 * const result = PrSessionRecordingResult.make({
 *   repository: PrRepository.make({ host: "github.com", owner: "beep-effect", name: "beep-effect" }),
 *   registryRowExists: false,
 *   mirrorWritten: true,
 * })
 * console.log(result.mirrorWritten) // true
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class PrSessionRecordingResult extends S.Opaque<PrSessionRecordingResult, { readonly brand: unique symbol }>()(
  S.Struct({ repository: PrRepository, registryRowExists: S.Boolean, mirrorWritten: S.Boolean }).pipe(
    $I.annoteSchema("PrSessionRecordingResult", {
      description: "Independent registry and run-mirror persistence outcomes.",
    })
  )
) {}

/**
 * Attempt registry append and run-directory mirroring independently.
 *
 * **Details**
 *
 * Both operations are attempted exactly once. Each failure emits an accurately
 * attributed warning and becomes a boolean outcome instead of failing publish.
 *
 * **Example** (Preserve a successful mirror after append failure)
 *
 * ```ts
 * import * as Effect from "effect/Effect";
 * import { persistPrSessionRecord, PrRepository } from "@beep/repo-cli/test/Yeet"
 *
 * const repository = PrRepository.make({ host: "github.com", owner: "beep-effect", name: "beep-effect" })
 * const persistence = persistPrSessionRecord(repository, Effect.fail("denied"), Effect.void)
 * console.log(Effect.isEffect(persistence)) // true
 * ```
 *
 * @param repository - Repository identity returned even when either persistence operation fails.
 * @param append - Registry append effect attempted first.
 * @param mirror - Run-directory mirror effect attempted independently of append.
 * @returns Separate registry and mirror success outcomes.
 * @category workflows
 * @since 0.0.0
 */
export const persistPrSessionRecord = Effect.fn("ProvenanceFooter.persistRecord")(function* <
  AppendError,
  AppendRequirements,
  MirrorError,
  MirrorRequirements,
>(
  repository: PrRepository,
  append: Effect.Effect<void, AppendError, AppendRequirements>,
  mirror: Effect.Effect<void, MirrorError, MirrorRequirements>
) {
  const appendExit = yield* Effect.exit(append);
  if (Exit.isFailure(appendExit))
    yield* Console.warn(`[yeet] provenance registry append skipped: ${Cause.pretty(appendExit.cause)}`);
  const mirrorExit = yield* Effect.exit(mirror);
  if (Exit.isFailure(mirrorExit))
    yield* Console.warn(`[yeet] provenance run mirror skipped: ${Cause.pretty(mirrorExit.cause)}`);
  return PrSessionRecordingResult.make({
    repository,
    registryRowExists: Exit.isSuccess(appendExit),
    mirrorWritten: Exit.isSuccess(mirrorExit),
  });
});

/**
 * Read whether the provenance footer carries its labels in this checkout.
 *
 * **Details**
 *
 * Reads `git config --get beep.provenance.labels` through `@beep/git`. Only
 * the value `off` (git trims surrounding whitespace, the comparison is
 * case-sensitive) turns the labels off; an unset key, any other value, or a
 * failed read keeps them on.
 *
 * **Example** (Read the labels switch)
 *
 * ```ts
 * import { readProvenanceLabels } from "@beep/repo-cli/test/Yeet"
 * import * as Effect from "effect/Effect";
 * const labels = readProvenanceLabels("/worktrees/beep-effect10")
 * console.log(Effect.isEffect(labels)) // true
 * ```
 *
 * @param repoRoot - Checkout whose git config holds `beep.provenance.labels`.
 * @returns `false` only when the key reads `off`.
 * @category detection
 * @since 0.0.0
 */
export const readProvenanceLabels = (repoRoot: string) =>
  readGitConfig(repoRoot, "beep.provenance.labels").pipe(
    Effect.map(O.match({ onNone: thunkTrue, onSome: (value) => value !== "off" })),
    Effect.orElseSucceed(thunkTrue)
  );

const toPrRepository = (url: string): O.Option<PrRepository> =>
  pipe(
    Str.match(repositoryPattern)(url),
    O.flatMap(([, owner, name]) =>
      owner === undefined || name === undefined
        ? O.none()
        : PrRepository.makeOption({ host: "github.com", owner: Str.toLowerCase(owner), name: Str.toLowerCase(name) })
    )
  );

const sameRepository = (self: PrRepository, that: PrRepository) => self.owner === that.owner && self.name === that.name;

/**
 * Resolve the current GitHub repository from the origin URL.
 *
 * **Details**
 *
 * `remote.origin.url` decides when it names a `github.com` repository. When
 * origin fetches from a mirror instead, the repository comes from origin's
 * push URLs (`remote.origin.pushurl`), provided they name exactly one
 * `github.com` repository: a checkout that fetches from a self-hosted mirror
 * and pushes to both the mirror and GitHub still publishes to GitHub. Both
 * reads use the configured values, never an `insteadOf` rewrite.
 *
 * **Example** (Build repository detection)
 *
 * ```ts
 * import { detectPrRepository } from "@beep/repo-cli/test/Yeet"
 * import * as Effect from "effect/Effect";
 * const detection = detectPrRepository("/worktrees/beep-effect10")
 * console.log(Effect.isEffect(detection)) // true
 * ```
 *
 * @param cwd - Checkout whose `origin` remote identifies the GitHub repository.
 * @returns The normalized `github.com` repository identity or a typed command error.
 * @category detection
 * @since 0.0.0
 */
export const detectPrRepository = Effect.fn("ProvenanceFooter.detectRepository")(function* (cwd: string) {
  const origin = yield* readGitConfig(cwd, "remote.origin.url").pipe(
    Effect.mapError(
      YeetCommandError.new("Failed to read the origin URL.", { command: "git config --get remote.origin.url" })
    )
  );
  const fetched = O.flatMap(origin, toPrRepository);
  if (O.isSome(fetched)) {
    return fetched.value;
  }
  const pushUrls = yield* Git.use((git) => git.configGetAll(cwd, "remote.origin.pushurl")).pipe(
    Effect.provideServiceEffect(Git, Git.make),
    Effect.mapError(
      YeetCommandError.new("Failed to read the origin push URLs.", {
        command: "git config --get-all remote.origin.pushurl",
      })
    )
  );
  return yield* pipe(
    A.map(pushUrls, toPrRepository),
    A.getSomes,
    A.dedupeWith(sameRepository),
    A.match({
      onEmpty: () => Effect.fail(YeetCommandError.make({ message: "Expected a github.com origin URL." })),
      onNonEmpty: ([repository, ...others]) =>
        A.isArrayEmpty(others)
          ? Effect.succeed(repository)
          : Effect.fail(
              YeetCommandError.make({ message: "Expected origin's push URLs to name one github.com repository." })
            ),
    })
  );
});

/**
 * Resolve the checkout's canonical home from its origin fetch URL, on any Git host.
 *
 * **Details**
 *
 * Reads the configured `remote.origin.url` (never an `insteadOf` rewrite) and
 * parses the SSH scp form, `ssh://` with an optional port and `https://`.
 * Push URLs are not consulted: the fetch URL names the home. Use
 * {@link detectPrRepository} for the GitHub repository pull requests live in.
 *
 * **Example** (Build checkout detection)
 *
 * ```ts
 * import { detectCheckoutRepository } from "@beep/repo-cli/test/Yeet"
 * import * as Effect from "effect/Effect"
 *
 * const detection = detectCheckoutRepository("/worktrees/beep-effect10")
 * console.log(Effect.isEffect(detection)) // true
 * ```
 *
 * @param cwd - Checkout whose `origin` remote names its home.
 * @returns The lower-cased checkout identity, or a typed error when origin is missing or unparsable.
 * @category detection
 * @since 0.0.0
 */
export const detectCheckoutRepository = Effect.fn("ProvenanceFooter.detectCheckoutRepository")(function* (cwd: string) {
  const origin = yield* readGitConfig(cwd, "remote.origin.url").pipe(
    Effect.mapError(
      YeetCommandError.new("Failed to read the origin URL.", { command: "git config --get remote.origin.url" })
    )
  );
  if (O.isNone(origin)) {
    return yield* YeetCommandError.make({ message: "Expected an origin remote URL." });
  }
  return yield* checkoutRepositoryFromRemoteUrl(origin.value).pipe(
    Effect.fromOption,
    Effect.mapError(() => YeetCommandError.make({ message: "Expected the origin URL to name host/owner/name." }))
  );
});

/**
 * Detect and assemble a registry row without writing it.
 *
 * **Example** (Build a current-session record)
 *
 * ```ts
 * import {
 *   makeCurrentPrSessionRecord,
 *   PrRepository,
 *   RepoRunContext,
 * } from "@beep/repo-cli/test/Yeet"
 * import * as Effect from "effect/Effect";
 * import * as O from "effect/Option"
 *
 * const context = RepoRunContext.make({
 *   base: "origin/main",
 *   branch: "feat/yeet-pr-resume-footer",
 *   cwd: "/worktrees/beep-effect10",
 *   head: "HEAD",
 *   originalArgv: [],
 *   packetDir: ".beep/yeet",
 *   repoRoot: "/worktrees/beep-effect10",
 *   turbo: { graphHealthStatus: "ok", graphHealthWarnings: [], tasks: [] },
 * })
 * const repository = PrRepository.make({ host: "github.com", owner: "beep-effect", name: "beep-effect" })
 * const record = makeCurrentPrSessionRecord(context, repository, O.some(42), O.none(), "created")
 * console.log(Effect.isEffect(record)) // true
 * ```
 *
 * @param context - Hydrated Yeet run context supplying repository and branch coordinates.
 * @param repository - Normalized GitHub repository stored in the local row.
 * @param prNumber - Pull-request number when GitHub has already assigned one.
 * @param prUrl - Pull-request URL when creation returned one.
 * @param role - Lifecycle action performed by the current session.
 * @param monitor - What a publish did about a readiness monitor, when it was one.
 * @returns A detected local registry row without writing workstation state.
 * @category constructors
 * @since 0.0.0
 */
export const makeCurrentPrSessionRecord = Effect.fn("ProvenanceFooter.makeRecord")(function* (
  context: RepoRunContext,
  repository: PrRepository,
  prNumber: O.Option<PrNumber>,
  prUrl: O.Option<string>,
  role: PrProvenanceRole,
  monitor: O.Option<PrPublishMonitor> = O.none()
) {
  const detector = yield* makePrProvenanceServiceLive();
  const provenance = yield* detector.detect(context.repoRoot, context.branch);
  const git = yield* Git;
  const headSha = yield* git
    .revParse(context.repoRoot, "HEAD")
    .pipe(Effect.mapError(adaptGitKitError(GitCommand.revParse("HEAD"), yeetGitOutputErrorAdapter)));
  const packets = yield* detectActivePackets(context.repoRoot, context.base, context.branch);
  const recordedAt = yield* DateTime.now;
  return PrSessionRecord.make({
    ...provenance,
    packets,
    schemaVersion: 1,
    repository,
    prNumber,
    prUrl,
    headSha,
    runId: yield* runIdForContext(context),
    role,
    recordedAt,
    ...O.getSomesStruct({ monitor }),
  });
});

/**
 * Append a current-session row and mirror it into the Yeet run directory.
 *
 * **Details**
 *
 * Registry and mirror failures are warnings: provenance must never turn a
 * successful publish or monitor operation into a failure.
 *
 * **Example** (Build a non-fatal recording workflow)
 *
 * ```ts
 * import { recordCurrentPrSession, RepoRunContext } from "@beep/repo-cli/test/Yeet"
 * import * as Effect from "effect/Effect";
 * import * as O from "effect/Option"
 *
 * const context = RepoRunContext.make({
 *   base: "origin/main",
 *   branch: "feat/yeet-pr-resume-footer",
 *   cwd: "/worktrees/beep-effect10",
 *   head: "HEAD",
 *   originalArgv: [],
 *   packetDir: ".beep/yeet",
 *   repoRoot: "/worktrees/beep-effect10",
 *   turbo: { graphHealthStatus: "ok", graphHealthWarnings: [], tasks: [] },
 * })
 * const recording = recordCurrentPrSession(context, 42, O.none(), "pushed")
 * console.log(Effect.isEffect(recording)) // true
 * ```
 *
 * @param context - Hydrated Yeet run context for the action being recorded.
 * @param prNumber - Positive pull-request number linked to the local session.
 * @param prUrl - Pull-request URL when the caller has one available.
 * @param role - Lifecycle action appended to the registry history.
 * @param registryOverride - Optional in-memory registry used by fixture-safe tests.
 * @param monitor - What a publish did about a readiness monitor, when it was one.
 * @returns Repository and independent persistence outcomes; detection failures become `None`.
 * @category workflows
 * @since 0.0.0
 */
export const recordCurrentPrSession = Effect.fn("ProvenanceFooter.recordCurrentSession")(function* (
  context: RepoRunContext,
  prNumber: PrNumber,
  prUrl: O.Option<string>,
  role: PrProvenanceRole,
  registryOverride?: PrSessionRegistryShape,
  monitor: O.Option<PrPublishMonitor> = O.none()
) {
  return yield* Effect.gen(function* () {
    const repository = yield* detectPrRepository(context.repoRoot);
    const record = yield* makeCurrentPrSessionRecord(context, repository, O.some(prNumber), prUrl, role, monitor);
    const registry = registryOverride ?? (yield* makePrSessionRegistryLive());
    return yield* persistPrSessionRecord(
      repository,
      registry.append(record),
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const mirror = yield* runArtifactPathForContext(context, "provenance.json");
        yield* fs.makeDirectory(path.dirname(mirror), { recursive: true, mode: 0o700 });
        const encodedRecord = yield* encodeRecord(record);
        yield* writeContainedFileString(path.dirname(mirror), mirror, encodedRecord);
      })
    );
  }).pipe(
    Effect.tapCause((cause) => Console.warn(`[yeet] provenance detection skipped: ${Cause.pretty(cause)}`)),
    Effect.option
  );
});

/**
 * Rebuild and stamp a PR footer solely from local registry rows.
 *
 * **Details**
 *
 * The existing PR body is used only as splice framing. Its visible labels and
 * JSON twin never become registry data or process arguments. After every
 * write, a bounded reconcile yields to newer foreign edits: the final body is
 * either that foreign body with the footer or, when contention outlasts the
 * bound, the concurrent edit itself: an edit the final write overtook is
 * restored when that write is still the latest body, and anything newer is
 * left untouched (the next monitor re-asserts the footer).
 *
 * **Example** (Build footer re-assertion)
 *
 * ```ts
 * import {
 *   ensureProvenanceFooter,
 *   PrRepository,
 *   RepoRunContext,
 * } from "@beep/repo-cli/test/Yeet"
 * import * as Effect from "effect/Effect";
 * const context = RepoRunContext.make({
 *   base: "origin/main",
 *   branch: "feat/yeet-pr-resume-footer",
 *   cwd: "/worktrees/beep-effect10",
 *   head: "HEAD",
 *   originalArgv: [],
 *   packetDir: ".beep/yeet",
 *   repoRoot: "/worktrees/beep-effect10",
 *   turbo: { graphHealthStatus: "ok", graphHealthWarnings: [], tasks: [] },
 * })
 * const repository = PrRepository.make({ host: "github.com", owner: "beep-effect", name: "beep-effect" })
 * const stamping = ensureProvenanceFooter(context, repository, 42)
 * console.log(Effect.isEffect(stamping)) // true
 * ```
 *
 * @param context - Hydrated Yeet run context used for local artifacts and the provenance labels.
 * @param repository - Registry partition whose rows supply the public projection.
 * @param prNumber - Positive pull-request number used for lookup and the typed resume fence.
 * @param registryOverride - Optional in-memory registry used by fixture-safe tests.
 * @returns The typed stamp outcome; {@link ProvenanceStampFailureStatus} members mean the footer could not be confirmed.
 * @category workflows
 * @since 0.0.0
 */
export const ensureProvenanceFooter = Effect.fn("ProvenanceFooter.ensure")(function* (
  context: RepoRunContext,
  repository: PrRepository,
  prNumber: PrNumber,
  registryOverride?: PrSessionRegistryShape
): Effect.fn.Return<
  ProvenanceStampOutcome,
  never,
  | Digest.Digest
  | FileSystem.FileSystem
  | Path.Path
  | ChildProcessSpawner.ChildProcessSpawner
  | SecureRandom.SecureRandom
  | ProvenanceGithubServices
> {
  return yield* Effect.gen(function* () {
    const registry = registryOverride ?? (yield* makePrSessionRegistryLive());
    const rows = yield* registry.lookup(repository, prNumber);
    if (!A.isReadonlyArrayNonEmpty(rows)) {
      const warning = `[yeet] provenance footer stamp skipped for PR #${prNumber}: no local registry rows were available`;
      yield* Console.warn(warning);
      return skippedStamp(warning);
    }
    const labels = yield* readProvenanceLabels(context.repoRoot);
    const publicValue = toPublicPrProvenance(rows, O.some(prNumber), labels);
    const rendered = renderPrProvenance(publicValue);
    const body = yield* readPrBody(prNumber);
    if (Str.Equivalence(splicePrProvenanceFooter(body, rendered), body)) return currentStamp(prNumber);
    const fresh = yield* readPrBodySnapshot(prNumber);
    const freshBody = fresh.body;
    const next = splicePrProvenanceFooter(freshBody, rendered);
    if (Str.Equivalence(next, freshBody)) return currentStamp(prNumber);
    const bodyPath = yield* runArtifactPathForContext(context, "pr-provenance-body.md");
    const baseline = fresh.updatedAt;
    return yield* reconcilePrBodyAfterWrite(
      repository,
      prNumber,
      bodyPath,
      rendered,
      freshBody,
      baseline,
      0,
      HashSet.empty<string>(),
      O.none()
    );
  }).pipe(
    Effect.catchCause((cause) => {
      const warning = `[yeet] provenance footer stamp skipped: ${Cause.pretty(cause)}`;
      return Console.warn(warning).pipe(Effect.as(skippedStamp(warning)));
    })
  );
});

/**
 * Record the monitored session, then run `stamp` on the recorded repository.
 *
 * **Details**
 *
 * The record is local: the origin URL and the session registry, with no GitHub call. A stamp
 * that cannot reach GitHub therefore never loses the record. A session that cannot be recorded
 * yields a `skipped` outcome without running the stamp.
 *
 * **Example** (Record and stamp in one step)
 *
 * ```ts
 * import { ensureProvenanceFooter, recordMonitoredPrSessionThen, RepoRunContext } from "@beep/repo-cli/test/Yeet"
 * import * as Effect from "effect/Effect"
 *
 * const context = RepoRunContext.make({
 *   base: "origin/main", branch: "feat/footer", cwd: ".", head: "HEAD",
 *   originalArgv: [], packetDir: ".beep/yeet", repoRoot: ".",
 *   turbo: { graphHealthStatus: "ok", graphHealthWarnings: [], tasks: [] }
 * })
 * const program = recordMonitoredPrSessionThen(context, 42, undefined, (repository) =>
 *   ensureProvenanceFooter(context, repository, 42)
 * )
 * console.log(Effect.isEffect(program)) // true
 * ```
 *
 * @param context - Hydrated Yeet context for the monitor invocation.
 * @param prNumber - Pull-request number observed once before polling begins.
 * @param registryOverride - Optional in-memory registry used by fixture-safe tests.
 * @param stamp - The footer stamp to run on the recorded repository.
 * @returns The stamp's outcome, or `skipped` when the session could not be recorded.
 * @category workflows
 * @since 0.0.0
 */
export const recordMonitoredPrSessionThen = Effect.fnUntraced(function* <E, R>(
  context: RepoRunContext,
  prNumber: PrNumber,
  registryOverride: PrSessionRegistryShape | undefined,
  stamp: (repository: PrRepository) => Effect.Effect<ProvenanceStampOutcome, E, R>
) {
  const recording = yield* recordCurrentPrSession(context, prNumber, O.none(), "monitored", registryOverride);
  if (O.isNone(recording)) {
    return skippedStamp(
      `[yeet] provenance footer stamp skipped for PR #${prNumber}: session recording was unavailable`
    );
  }
  return yield* stamp(recording.value.repository);
});

/**
 * Record the current monitor session and re-assert its public provenance footer once.
 *
 * **Example** (Build the monitor provenance prelude)
 *
 * ```ts
 * import { recordMonitoredPrSession, RepoRunContext } from "@beep/repo-cli/test/Yeet"
 * import * as Effect from "effect/Effect";
 * const context = RepoRunContext.make({
 *   base: "origin/main", branch: "feat/footer", cwd: ".", head: "HEAD",
 *   originalArgv: [], packetDir: ".beep/yeet", repoRoot: ".",
 *   turbo: { graphHealthStatus: "ok", graphHealthWarnings: [], tasks: [] }
 * })
 * console.log(Effect.isEffect(recordMonitoredPrSession(context, 42))) // true
 * ```
 *
 * @param context - Hydrated Yeet context for the monitor invocation.
 * @param prNumber - Pull-request number observed once before polling begins.
 * @param registryOverride - Optional in-memory registry used by fixture-safe tests.
 * @returns The typed stamp outcome, `skipped` when the session could not be recorded.
 * @category workflows
 * @since 0.0.0
 */
export const recordMonitoredPrSession = Effect.fn("ProvenanceFooter.recordMonitoredSession")(function* (
  context: RepoRunContext,
  prNumber: PrNumber,
  registryOverride?: PrSessionRegistryShape
) {
  return yield* recordMonitoredPrSessionThen(context, prNumber, registryOverride, (repository) =>
    ensureProvenanceFooter(context, repository, prNumber, registryOverride)
  );
});
