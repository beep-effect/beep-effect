/**
 * Preservation-first removal service for managed Git worktrees.
 *
 * Archive mode atomically renames the checkout aside first, so nothing new can
 * land under the original path, refuses while any same-uid process still holds
 * the fenced copy by cwd or open descriptor (a self-retirement exempts its own
 * session and an idle Claude Desktop Terminal panel shell standing in it by
 * cwd; a process holding only an inotify watch, such as an editor's file
 * watcher, is named in the receipt and never refuses, and its walk of the
 * renamed tree is waited out), then captures the fenced copy: the
 * target commit becomes reachable through a create-only ref, tracked and
 * untracked residue is written outside the checkout, the git-ignored `.beep`
 * entries residue-reap treats as owner material or protected bookkeeping are
 * moved into the residue root (a clean lane that carries them is archived for
 * them alone), and only then is the fenced copy deleted and its branch ref
 * removed by compare-and-swap on the archived head.
 * Every removal, plain or archive, first files the checkout's git-ignored Yeet
 * attempt journals in the workstation attempt-journal store (inside the fence
 * for an archive retirement, before any capture); the store location is
 * validated against the checkout's original path before anything is renamed,
 * and a failed export refuses the removal and deletes nothing.
 * A pruned upstream never fails the retirement: the manifest records the
 * pruned upstream together with the verdict that judged the tip pushed (a tip
 * on the remote default branch, or a merged pull request at exactly that
 * head), and anything unproven stays preserved.
 * Plain removal keeps its existing refusal when the target has uncommitted
 * changes.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { Git, GitOptions } from "@beep/git/Git";
import { GitCommand } from "@beep/git/GitCommand";
import { PullRequest } from "@beep/github/PullRequest";
import { PageOptions } from "@beep/github/Rest";
import { $RepoCliId } from "@beep/identity/packages";
import { PosInt } from "@beep/repo-cli-kit/schema/PosInt";
import { findRepoRoot } from "@beep/repo-utils";
import { LiteralKit, Sha256Hex, Sha256HexFromBytes } from "@beep/schema";
import { GitObjectId } from "@beep/schema/Conformance";
import { A, O, Str } from "@beep/utils";
import { sha256 } from "@noble/hashes/sha2.js";
import * as Bool from "effect/Boolean";
import * as Cause from "effect/Cause";
import * as Config from "effect/Config";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Hex from "effect/encoding/Hex";
import * as FileSystem from "effect/FileSystem";
import { dual, pipe } from "effect/Function";
import * as HashMap from "effect/HashMap";
import * as HashSet from "effect/HashSet";
import * as Layer from "effect/Layer";
import * as Match from "effect/Match";
import * as N from "effect/Number";
import * as Path from "effect/Path";
import * as P from "effect/Predicate";
import * as R from "effect/Record";
import * as Ref from "effect/Ref";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import * as Stream from "effect/Stream";
import {
  GithubClientRequest,
  GithubIdentity,
  layerGithubClientFor,
  layerGithubRepoFor,
} from "../../internal/github/GithubIdentity.ts";
import { adaptGitKitError, collectUntrackedPaths, resolveGitCommit } from "../../internal/repo-run/GitExec.ts";
import { PATIENT_GIT_OPTIONS, patientGit } from "../../internal/repo-run/PatientGit.ts";
import {
  ancestryPidsOf,
  invokerAncestryPids,
  ProcessAttachmentKind,
  processName,
  scanProcessAttachments,
  sessionRootOf,
} from "../../internal/repo-run/ProcessAttachment.ts";
import {
  DesktopTerminalShellState,
  descendsFromProcess,
  desktopTerminalShellState,
  invokerSessionRoot,
  ProcessTable,
  processLineage,
} from "../../internal/repo-run/ProcessTable.ts";
import { isRetainedCheckoutResidueName } from "../Janitor/internal/ResidueReap.ts";
import { AttemptJournalStore } from "../Yeet/internal/AttemptJournalStore.ts";
import { resolveWorktreeRemovalRoots, worktreeRemovalCandidates } from "./internal/RemovalRoots.ts";
import { WorktreeCommandError, WorktreeDirtyError, WorktreePreservationError } from "./Worktree.errors.ts";
import {
  WorktreeArchivePlan,
  WorktreeBeepMaterialEntry,
  WorktreeFenceSettlePolicy,
  WorktreeInotifyWatcher,
  WorktreeRemovalReceipt,
  WorktreeRemovalRequest,
  WorktreeRepositoryHash,
  WorktreeResidueManifest,
  WorktreeResidueReason,
  WorktreeUnpushedInspection,
  WorktreeUpstreamState,
  worktreeListEntriesFromGit,
} from "./Worktree.schemas.ts";
import type { WorktreeEntry as GitWorktreeEntry } from "@beep/git/Git";
import type { GitInvocation } from "@beep/git/GitCommand";
import type { PullRequestInfo } from "@beep/github/PullRequest";
import type { Repo } from "@beep/github/Repo";
import type * as Digest from "effect/crypto/Digest";
import type * as SecureRandom from "effect/crypto/SecureRandom";
import type * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import type { GithubIdentityError } from "../../internal/github/GithubIdentity.ts";
import type { GitCommandErrorAdapter, GitKitError } from "../../internal/repo-run/GitExec.ts";
import type { ProcessAttachment } from "../../internal/repo-run/ProcessAttachment.ts";
import type {
  AttemptJournalExport,
  AttemptJournalStoreError,
  AttemptJournalStoreLocation,
} from "../Yeet/internal/AttemptJournalStore.schemas.ts";
import type { WorktreeRemovalRoot } from "./internal/RemovalRoots.schemas.ts";
import type {
  WorktreeListEntry,
  WorktreeResidueReason as WorktreeResidueReasonType,
  WorktreeUpstreamVerdict,
} from "./Worktree.schemas.ts";

const $I = $RepoCliId.create("commands/Worktree/Worktree.service");

const RESIDUE_ROOT_ENV = "BEEP_WORKTREE_RESIDUE_ROOT";
const textEncoder = new TextEncoder();

const isWorktreeRemovalName = S.is(WorktreeRemovalRequest.fields.name);
const decodeGitObjectId = S.decodeUnknownEffect(GitObjectId);
const decodeSha256HexFromBytes = S.decodeUnknownEffect(Sha256HexFromBytes);
const decodeWorktreeRepositoryHash = S.decodeUnknownEffect(WorktreeRepositoryHash);
const encodeResidueManifest = S.encodeEffect(S.fromJsonString(WorktreeResidueManifest, { space: 2 }));

/**
 * **Example** (Describe a merged pull request)
 *
 * ```ts
 * import { WorktreeMergedPullRequest } from "@beep/repo-cli/commands/Worktree"
 *
 * const merged = WorktreeMergedPullRequest.make({
 *   number: 1098,
 *   headRefOid: "1ed08f66df016a18c6d7d56bd97aa778912cb37b",
 * })
 * console.log(merged.number) // 1098
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export class WorktreeMergedPullRequest extends S.Opaque<WorktreeMergedPullRequest, { readonly brand: unique symbol }>()(
  S.Struct({ number: PosInt, headRefOid: S.String }).pipe(
    $I.annoteSchema("WorktreeMergedPullRequest", {
      description: "One merged pull request of a branch: its number and the head sha GitHub recorded.",
    })
  )
) {}

const decodeMergedPullRequest = S.decodeUnknownEffect(WorktreeMergedPullRequest);

// The identity `gh pr list` spoke as: the operator's own `gh` login (`gh auth token`, which
// also answers `GH_TOKEN`), so the REST reads see exactly the pull requests the CLI saw.
const WORKTREE_GH_LOGIN_IDENTITY = GithubIdentity.make({
  kind: "gh-cli",
  tokenRef: O.none(),
  appId: O.none(),
  installationId: O.none(),
  privateKeyRef: O.none(),
});

/**
 * The `@beep/github` pull-request reader and repository for one checkout, speaking as the `gh` login.
 *
 * **Details**
 *
 * The repository is `GH_REPO` or the checkout's `origin` remote, the two places `gh` resolved
 * `{owner}/{repo}` from. An unresolvable token or repository fails the layer with
 * `GithubIdentityError`; the Worktree readers fold that into "could not answer".
 *
 * **Example** (Build the layer for a lane)
 *
 * ```ts
 * import { layerWorktreeGithub } from "@beep/repo-cli/commands/Worktree"
 * import * as Layer from "effect/Layer"
 *
 * console.log(Layer.isLayer(layerWorktreeGithub("/work/lane"))) // true
 * ```
 *
 * @param cwd - The checkout whose `gh` login and `origin` remote are used.
 * @returns A layer providing `PullRequest` and `Repo`.
 * @category layers
 * @since 0.0.0
 */
export const layerWorktreeGithub = (
  cwd: string
): Layer.Layer<PullRequest | Repo, GithubIdentityError, ChildProcessSpawner.ChildProcessSpawner> =>
  Layer.mergeAll(
    PullRequest.layer.pipe(
      Layer.provide(layerGithubClientFor(GithubClientRequest.make({ identity: WORKTREE_GH_LOGIN_IDENTITY, cwd })))
    ),
    layerGithubRepoFor(cwd)
  );

/**
 * List the pull requests whose head branch is `branch` in one state, newest first.
 *
 * **Details**
 *
 * Reads `GET /repos/{owner}/{repo}/pulls?head=<owner>:<branch>&state=<state>` through
 * {@link layerWorktreeGithub}, every page. Any token, repository, transport or decode failure
 * answers `None`, so an unavailable or unauthenticated GitHub can only make a caller more
 * conservative. GitHub has no `merged` state: callers filter `closed` rows on `merged`.
 *
 * **Example** (Build the listing effect)
 *
 * ```ts
 * import { branchPullRequests } from "@beep/repo-cli/commands/Worktree"
 * import * as Effect from "effect/Effect"
 *
 * console.log(Effect.isEffect(branchPullRequests("/work/lane", "feat/lane", "open"))) // true
 * ```
 *
 * @param cwd - Any directory inside the repository.
 * @param branch - The pull requests' head branch name.
 * @param state - `open` or `closed` (merged pull requests are closed).
 * @returns The pull requests, or `None` when GitHub could not answer.
 * @category queries
 * @since 0.0.0
 */
export const branchPullRequests = Effect.fn("WorktreeGithub.branchPullRequests")(function* (
  cwd: string,
  branch: string,
  state: "open" | "closed"
): Effect.fn.Return<O.Option<ReadonlyArray<PullRequestInfo>>, never, ChildProcessSpawner.ChildProcessSpawner> {
  const listing = PullRequest.use((pulls) => pulls.list({ head: branch, state, page: PageOptions.all }));
  return yield* Layer.build(layerWorktreeGithub(cwd)).pipe(
    Effect.flatMap((context) => Effect.provideContext(listing, context)),
    Effect.scoped,
    Effect.option
  );
});

/**
 * List the merged pull requests whose head branch is `branch`, newest first.
 *
 * **Details**
 *
 * The closed pull requests from {@link branchPullRequests} that merged, as
 * `{ number, headRefOid }` rows (the head sha GitHub recorded). Any GitHub
 * failure or undecodable row answers `None`, so an unavailable or
 * unauthenticated GitHub can only make a caller more conservative.
 *
 * **Example** (Build the listing effect)
 *
 * ```ts
 * import { mergedPullRequestsForBranch } from "@beep/repo-cli/commands/Worktree"
 * import * as Effect from "effect/Effect"
 *
 * console.log(Effect.isEffect(mergedPullRequestsForBranch("/work/lane", "feat/lane"))) // true
 * ```
 *
 * @param cwd - Any directory inside the repository.
 * @param branch - The pull requests' head branch name.
 * @returns The merged pull requests, or `None` when GitHub could not answer.
 * @category queries
 * @since 0.0.0
 */
export const mergedPullRequestsForBranch = Effect.fn("WorktreeMergedPullRequestProbe.mergedPullRequestsForBranch")(
  function* (
    cwd: string,
    branch: string
  ): Effect.fn.Return<
    O.Option<ReadonlyArray<WorktreeMergedPullRequest>>,
    never,
    ChildProcessSpawner.ChildProcessSpawner
  > {
    const closed = yield* branchPullRequests(cwd, branch, "closed");
    return yield* O.match(closed, {
      onNone: () => Effect.succeedNone,
      onSome: (rows) =>
        Effect.forEach(
          A.filter(rows, (row) => row.merged),
          (row) => decodeMergedPullRequest({ number: row.number, headRefOid: row.headSha }),
          { concurrency: 1 }
        ).pipe(Effect.option),
    });
  }
);

/**
 * Service contract answering whether a merged pull request landed exactly the tip being retired.
 *
 * @category services
 * @since 0.0.0
 */
export interface WorktreeMergedPullRequestProbeShape {
  /**
   * Number of the merged pull request for `branch` whose head is exactly `head`,
   * or none when no such pull request exists or the question cannot be answered.
   *
   * @since 0.0.0
   */
  readonly mergedAtHead: (
    cwd: string,
    branch: string,
    head: GitObjectId
  ) => Effect.Effect<O.Option<PosInt>, never, SecureRandom.SecureRandom | ChildProcessSpawner.ChildProcessSpawner>;
}

/**
 * Service tag for the merged-pull-request probe consulted once a branch upstream was pruned.
 *
 * **When to use**
 *
 * Use with {@link WorktreeRemovalServiceLayer} to substitute the GitHub-backed
 * probe in tests or offline runs; {@link WorktreeRemovalServiceLive} already
 * carries the live probe.
 *
 * **Example** (Stub the probe with a fixed merged pull request)
 *
 * ```ts
 * import * as S from "effect/Schema"
 * import { WorktreeMergedPullRequestProbe } from "@beep/repo-cli/commands/Worktree"
 * import * as Effect from "effect/Effect";
 * import * as Layer from "effect/Layer";
 * import * as O from "effect/Option"
 *
 * const PosInt = S.Int.check(S.isGreaterThan(0))
 *
 * const stub = Layer.succeed(
 *   WorktreeMergedPullRequestProbe,
 *   WorktreeMergedPullRequestProbe.of({ mergedAtHead: () => Effect.succeed(PosInt.makeOption(1098)) })
 * )
 * console.log(typeof stub) // "object"
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export class WorktreeMergedPullRequestProbe extends Context.Service<
  WorktreeMergedPullRequestProbe,
  WorktreeMergedPullRequestProbeShape
>()($I`WorktreeMergedPullRequestProbe`) {}

const githubMergedAtHead = Effect.fn("WorktreeMergedPullRequestProbe.githubMergedAtHead")(function* (
  cwd: string,
  branch: string,
  head: GitObjectId
): Effect.fn.Return<O.Option<PosInt>, never, SecureRandom.SecureRandom | ChildProcessSpawner.ChildProcessSpawner> {
  // Any GitHub failure or undecodable payload answers none: an unavailable probe can only
  // make the retirement more conservative, never fail it.
  const rows = yield* mergedPullRequestsForBranch(cwd, branch);
  return pipe(
    rows,
    O.flatMap(A.findFirst((row) => Str.Equivalence(row.headRefOid, head))),
    O.map((row) => row.number)
  );
});

/**
 * Live merged-pull-request probe backed by {@link mergedPullRequestsForBranch}.
 *
 * **Details**
 *
 * Any token, repository, transport or decode failure, or a head mismatch,
 * answers none, so an unavailable or unauthenticated GitHub can only make the
 * removal more conservative, never fail it.
 *
 * **Example** (Reference the live probe layer)
 *
 * ```ts
 * import { WorktreeMergedPullRequestProbeLive } from "@beep/repo-cli/commands/Worktree"
 *
 * console.log(typeof WorktreeMergedPullRequestProbeLive) // "object"
 * ```
 *
 * @category layers
 * @since 0.0.0
 */
export const WorktreeMergedPullRequestProbeLive: Layer.Layer<WorktreeMergedPullRequestProbe> = Layer.succeed(
  WorktreeMergedPullRequestProbe,
  WorktreeMergedPullRequestProbe.of({ mergedAtHead: githubMergedAtHead })
);

/**
 * Suggested command an operator can run to delete a retired branch.
 *
 * **Example** (Render the cleanup hint after a removal)
 *
 * ```ts
 * import { branchDeleteCommand } from "@beep/repo-cli/commands/Worktree"
 *
 * console.log(branchDeleteCommand("feat/feature-x")) // "git branch -D feat/feature-x"
 * ```
 *
 * @param branch - Branch left behind after a worktree is removed.
 * @returns The `git branch -D <branch>` command string.
 * @category utilities
 * @since 0.0.0
 */
export const branchDeleteCommand = (branch: string): string => `git branch -D ${branch}`;

/**
 * Build the deterministic archive-ref and filesystem layout for a retirement.
 *
 * **Example** (Plan residue paths)
 *
 * ```ts
 * import { WorktreeRepositoryHash, worktreeArchivePlan } from "@beep/repo-cli/commands/Worktree"
 * import * as Effect from "effect/Effect";
 * import * as Path from "effect/Path";
 * const program = Effect.map(Path.Path, (path) =>
 *   worktreeArchivePlan(
 *     path,
 *     "/cache",
 *     "beep-effect",
 *     WorktreeRepositoryHash.make("0123456789ab"),
 *     "feature-x",
 *     "20260902-123456"
 *   )
 * )
 * console.log(Effect.isEffect(program)) // true
 * ```
 *
 * @param path - Platform path service used to build native filesystem paths.
 * @param residueBaseRoot - Configured base directory for all worktree residue.
 * @param repoBasename - Basename of the repository's main checkout.
 * @param repositoryHash - First 12 hex digits of the absolute main-checkout identity hash.
 * @param name - Managed worktree name.
 * @param stamp - UTC `YYYYMMDD-HHMMSS` retirement stamp.
 * @returns The archive ref, residue directory, and artifact paths.
 * @category utilities
 * @since 0.0.0
 */
export const worktreeArchivePlan: {
  (
    path: Path.Path,
    residueBaseRoot: string,
    repoBasename: string,
    repositoryHash: WorktreeRepositoryHash,
    name: string,
    stamp: string
  ): WorktreeArchivePlan;
  (
    residueBaseRoot: string,
    repoBasename: string,
    repositoryHash: WorktreeRepositoryHash,
    name: string,
    stamp: string
  ): (path: Path.Path) => WorktreeArchivePlan;
} = dual(
  6,
  (
    path: Path.Path,
    residueBaseRoot: string,
    repoBasename: string,
    repositoryHash: WorktreeRepositoryHash,
    name: string,
    stamp: string
  ) => {
    const sanitizedName = pipe(
      name,
      Str.replaceAll(/[^0-9A-Za-z._-]+/gu, "-"),
      Str.replaceAll(/-+/gu, "-"),
      Str.replaceAll(/\.{2,}/gu, "-"),
      Str.replaceAll(/-+/gu, "-"),
      Str.replaceAll(/^[.-]+|[.-]+$/gu, "")
    );
    const nonEmptyName = Str.isEmpty(sanitizedName) ? "worktree" : sanitizedName;
    const refName = Str.endsWith(".lock")(nonEmptyName) ? `${nonEmptyName}-worktree` : nonEmptyName;
    const residueRoot = path.join(residueBaseRoot, `${repoBasename}-${repositoryHash}`, `${refName}-${stamp}`);
    return WorktreeArchivePlan.make({
      archiveRef: `refs/archive/worktrees/${refName}/${stamp}`,
      residueRoot,
      patchPath: path.join(residueRoot, "tracked.patch"),
      untrackedRoot: path.join(residueRoot, "untracked"),
      materialRoot: path.join(residueRoot, "beep-material"),
      manifestPath: path.join(residueRoot, "manifest.json"),
    });
  }
);

const residueReasonMatcher = Match.type<{ readonly dirty: boolean; readonly unpushed: boolean }>().pipe(
  Match.when({ dirty: true, unpushed: true }, () => WorktreeResidueReason.Enum["dirty+unpushed"]),
  Match.when({ dirty: true }, () => WorktreeResidueReason.Enum.dirty),
  Match.when({ unpushed: true }, () => WorktreeResidueReason.Enum["unpushed-commits"]),
  Match.orElse(() => WorktreeResidueReason.Enum.clean)
);

/**
 * Classify the state that makes archive retirement necessary.
 *
 * **Example** (Classify dirty and unpushed state)
 *
 * ```ts
 * import { worktreeResidueReason } from "@beep/repo-cli/commands/Worktree"
 *
 * console.log(worktreeResidueReason(true, true)) // "dirty+unpushed"
 * console.log(worktreeResidueReason(false, false)) // "clean"
 * ```
 *
 * @param dirty - Whether tracked or untracked changes are present.
 * @param unpushed - Whether commits are absent from `origin/main` or the branch upstream.
 * @returns The manifest reason literal.
 * @category utilities
 * @since 0.0.0
 */
export const worktreeResidueReason: {
  (dirty: boolean, unpushed: boolean): WorktreeResidueReasonType;
  (unpushed: boolean): (dirty: boolean) => WorktreeResidueReasonType;
} = dual(
  2,
  (dirty: boolean, unpushed: boolean): WorktreeResidueReasonType => residueReasonMatcher({ dirty, unpushed })
);

/**
 * Service contract for legacy and preservation-first worktree removal.
 *
 * @category services
 * @since 0.0.0
 */
export interface WorktreeRemovalServiceShape {
  /**
   * Inspect whether `HEAD` contains commits absent from the remote default
   * branch or the branch upstream; a pruned upstream defers to the default
   * branch instead of failing.
   *
   * @since 0.0.0
   */
  readonly hasUnpushedCommits: (
    targetPath: string,
    branch: O.Option<string>
  ) => Effect.Effect<boolean, WorktreeCommandError>;
  /**
   * Remove one resolved managed worktree, preserving residue first when
   * archive mode finds dirty state or unpushed commits.
   *
   * @since 0.0.0
   */
  readonly remove: (
    request: WorktreeRemovalRequest
  ) => Effect.Effect<WorktreeRemovalReceipt, WorktreeCommandError | WorktreeDirtyError | WorktreePreservationError>;
}

/**
 * Service tag for worktree removal and retirement inspection.
 *
 * **Example** (Access the removal service)
 *
 * ```ts
 * import { WorktreeRemovalService } from "@beep/repo-cli/commands/Worktree"
 * import * as Effect from "effect/Effect";
 * import * as O from "effect/Option"
 *
 * const program = Effect.map(WorktreeRemovalService, (service) => service.hasUnpushedCommits("/repo", O.none()))
 * console.log(Effect.isEffect(program)) // true
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export class WorktreeRemovalService extends Context.Service<WorktreeRemovalService, WorktreeRemovalServiceShape>()(
  $I`WorktreeRemovalService`
) {}

type WorktreeRemovalServiceRequirements =
  | Digest.Digest
  | SecureRandom.SecureRandom
  | FileSystem.FileSystem
  | Path.Path
  | ChildProcessSpawner.ChildProcessSpawner
  | Git
  | WorktreeMergedPullRequestProbe
  | AttemptJournalStore;

type UpstreamProbeRequirements =
  | SecureRandom.SecureRandom
  | ChildProcessSpawner.ChildProcessSpawner
  | Git
  | WorktreeMergedPullRequestProbe;

/**
 * The Worktree command's `GitCommandErrorAdapter`: one failure message for every git read.
 *
 * **Details**
 *
 * A spawn failure carries the message and the command line; a non-zero exit appends the exit code.
 * The `Git`-backed readers of the Worktree group (`Worktree.command.ts`, `Reap.service.ts`) fold the
 * kit's typed errors through it with `adaptGitKitError`, so they keep the wording the bounded
 * capture produced (repo-cli-gh-git-consolidation W2, SPEC D-10).
 *
 * **Example** (Render a non-zero exit)
 *
 * ```ts
 * import { worktreeGitErrorAdapter } from "@beep/repo-cli/commands/Worktree"
 *
 * const adapter = worktreeGitErrorAdapter("Failed to list git worktrees.")
 * const error = adapter.onNonZeroExit({ commandLine: "git worktree list --porcelain -z", exitCode: 128, output: "" })
 * console.log(error.message) // "Failed to list git worktrees. (exit 128)."
 * ```
 *
 * @param failMessage - Message attached to spawn and non-zero-exit failures.
 * @returns The adapter for one git read.
 * @category errors
 * @since 0.0.0
 */
export const worktreeGitErrorAdapter = (failMessage: string): GitCommandErrorAdapter<WorktreeCommandError> => ({
  onSpawnFailure: (commandLine) => WorktreeCommandError.new(failMessage, { command: commandLine }),
  onNonZeroExit: ({ commandLine, exitCode }) =>
    WorktreeCommandError.make({ message: `${failMessage} (exit ${exitCode}).`, command: commandLine, exitCode }),
  onTruncated: O.none(),
});

/**
 * Locate the repository from `startFrom` and read its registered worktrees through `Git.worktreeList`.
 *
 * **Details**
 *
 * The listing is fail-closed: a kit failure folds through {@link worktreeGitErrorAdapter} with
 * `failMessage`, and unparseable output becomes the "must use NUL delimiters" refusal. Entries are
 * mapped onto {@link WorktreeListEntry}, main checkout first, the order `git worktree list` reports.
 *
 * **Example** (List the worktrees of the current repository)
 *
 * ```ts
 * import { listRepositoryWorktrees } from "@beep/repo-cli/commands/Worktree"
 * import * as Effect from "effect/Effect"
 *
 * const listing = listRepositoryWorktrees(undefined, "Failed to list git worktrees.")
 * console.log(Effect.isEffect(listing)) // true
 * ```
 *
 * @param startFrom - Directory to resolve the repository root from; the process cwd when omitted.
 * @param failMessage - Message attached to a failed listing.
 * @returns The repository root and its worktree entries.
 * @category use-cases
 * @since 0.0.0
 */
export const listRepositoryWorktrees = Effect.fn("Worktree.listRepositoryWorktrees")(function* (
  startFrom: string | undefined,
  failMessage: string
): Effect.fn.Return<
  { readonly currentRoot: string; readonly entries: ReadonlyArray<WorktreeListEntry> },
  WorktreeCommandError,
  FileSystem.FileSystem | Path.Path | SecureRandom.SecureRandom | ChildProcessSpawner.ChildProcessSpawner | Git
> {
  const git = yield* Git;
  const currentRoot = yield* findRepoRoot(startFrom).pipe(
    Effect.mapError(WorktreeCommandError.new("Failed to locate the current repository root."))
  );
  const entries = yield* git.worktreeList(currentRoot).pipe(
    Effect.mapBoth({
      onFailure: adaptGitKitError(
        GitCommand.worktreeList(),
        worktreeGitErrorAdapter(failMessage),
        O.some(() => WorktreeCommandError.make({ message: "Git worktree listing must use NUL delimiters." }))
      ),
      onSuccess: worktreeListEntriesFromGit,
    })
  );
  return { currentRoot, entries };
});

const preservationErrorAdapter = (
  step: WorktreePreservationError["step"],
  failMessage: string,
  path?: string
): GitCommandErrorAdapter<WorktreePreservationError> => ({
  onSpawnFailure: (commandLine) => (cause) =>
    WorktreePreservationError.new(step, `${failMessage} Command: ${commandLine}.`, {
      cause,
      ...O.getSomesStruct({ path: O.fromUndefinedOr(path) }),
    }),
  onNonZeroExit: ({ commandLine, exitCode, output }) =>
    WorktreePreservationError.new(step, `${failMessage} Command: ${commandLine}; exit ${exitCode}. ${output}`, {
      ...O.getSomesStruct({ path: O.fromUndefinedOr(path) }),
    }),
  onTruncated: O.none(),
});

// Folds one kit member's failure through the preservation adapter, so every migrated
// probe keeps its step, its failure message and the affected path.
const preservationFailure =
  (
    invocation: GitInvocation,
    step: WorktreePreservationError["step"],
    failMessage: string,
    path?: string,
    onMalformed: O.Option<() => WorktreePreservationError> = O.none()
  ) =>
  (error: GitKitError): WorktreePreservationError =>
    adaptGitKitError(error, invocation, preservationErrorAdapter(step, failMessage, path), onMalformed);

// A pre-spawn refusal (`kind: "refused"`): for `updateRef`, a refname `check-ref-format` rejects.
const isRefusal = (error: GitKitError): boolean => P.isTagged("GitCommandError")(error) && error.kind === "refused";

const countCommits = Effect.fn("WorktreeRemovalService.countCommits")(function* (
  targetPath: string,
  revision: string,
  step: WorktreePreservationError["step"]
): Effect.fn.Return<number, WorktreePreservationError, Git> {
  const git = yield* Git;
  return yield* git.revListCount(targetPath, revision).pipe(
    Effect.mapError(
      preservationFailure(
        GitCommand.revListCount(revision),
        step,
        `Failed to count commits in ${revision}.`,
        targetPath,
        O.some(() => WorktreePreservationError.new(step, "Git returned an invalid commit count."))
      )
    )
  );
});

const ORIGIN_REMOTE_PREFIX = "refs/remotes/origin/";
const ORIGIN_DEFAULT_BRANCH = "main";
const UPSTREAM_UNSET: WorktreeUpstreamState = { _tag: "unset" };

const refExists = Effect.fn("WorktreeRemovalService.refExists")(function* (
  targetPath: string,
  ref: string,
  step: WorktreePreservationError["step"],
  failMessage: string
): Effect.fn.Return<boolean, WorktreePreservationError, Git> {
  const git = yield* Git;
  // for-each-ref also lists refs nested under the pattern, so only an exact
  // refname row proves that the ref itself exists.
  const entries = yield* git
    .forEachRef(targetPath, { patterns: [ref] })
    .pipe(Effect.mapError(preservationFailure(GitCommand.forEachRef([ref]), step, failMessage, targetPath)));
  return A.some(entries, (entry) => Str.Equivalence(entry.ref, ref));
});

const resolveOriginDefaultBranch = Effect.fn("WorktreeRemovalService.resolveOriginDefaultBranch")(function* (
  targetPath: string
): Effect.fn.Return<string, WorktreePreservationError, Git> {
  const git = yield* Git;
  const named = yield* git
    .defaultBranch(targetPath, { remote: "origin" })
    .pipe(
      Effect.mapError(
        preservationFailure(
          GitCommand.defaultBranch("origin"),
          "inspect-origin-main",
          "Failed to inspect origin/HEAD.",
          targetPath
        )
      )
    );
  // symbolic-ref still names the target of a dangling origin/HEAD, so only a branch
  // whose remote-tracking ref exists counts; anything else falls back to `main`.
  const resolved = yield* O.match(named, {
    onNone: () => Effect.succeedNone,
    onSome: (name) =>
      refExists(
        targetPath,
        `${ORIGIN_REMOTE_PREFIX}${name}`,
        "inspect-origin-main",
        "Failed to inspect origin/HEAD."
      ).pipe(Effect.map((exists) => O.filter(O.some(name), () => exists))),
  });
  return O.getOrElse(resolved, () => ORIGIN_DEFAULT_BRANCH);
});

const resolveHeadObjectId = Effect.fn("WorktreeRemovalService.resolveHeadObjectId")(function* (
  targetPath: string,
  step: WorktreePreservationError["step"]
): Effect.fn.Return<GitObjectId, WorktreePreservationError, Git> {
  const headOutput = yield* resolveGitCommit(
    targetPath,
    "HEAD",
    preservationErrorAdapter(step, "Failed to resolve the worktree HEAD.", targetPath)
  );
  return yield* decodeGitObjectId(Str.trim(headOutput)).pipe(
    Effect.mapError((cause) =>
      WorktreePreservationError.new(step, "Git returned an invalid full object id for HEAD.", {
        cause,
        path: targetPath,
      })
    )
  );
});

const judgePrunedUpstream = Effect.fn("WorktreeRemovalService.judgePrunedUpstream")(function* (
  targetPath: string,
  branchName: string,
  base: O.Option<string>,
  baseCount: number
): Effect.fn.Return<WorktreeUpstreamVerdict, WorktreePreservationError, UpstreamProbeRequirements> {
  // The pruned upstream can no longer be counted against, so the verdict records what
  // proved the tip pushed instead. A tip already reachable from the remote default
  // branch needs no further evidence; otherwise only a merged pull request at exactly
  // this head proves it. This evidence does not change the base-range count:
  // a squash-merged tip still gets an archive ref when its commits are absent
  // from the default branch, whether the verdict is merged or unverified.
  if (O.isSome(base) && baseCount === 0) {
    return { _tag: "ancestor-of-base", base: base.value };
  }
  const probe = yield* WorktreeMergedPullRequestProbe;
  const head = yield* resolveHeadObjectId(targetPath, "inspect-upstream");
  const merged = yield* probe.mergedAtHead(targetPath, branchName, head);
  return O.match(merged, {
    onNone: (): WorktreeUpstreamVerdict => ({ _tag: "unverified" }),
    onSome: (number): WorktreeUpstreamVerdict => ({ _tag: "merged-pull-request", number }),
  });
});

const inspectUpstreamState = Effect.fn("WorktreeRemovalService.inspectUpstreamState")(function* (
  targetPath: string,
  branch: O.Option<string>,
  judgePruned: (
    branchName: string
  ) => Effect.Effect<WorktreeUpstreamVerdict, WorktreePreservationError, UpstreamProbeRequirements>
): Effect.fn.Return<WorktreeUpstreamState, WorktreePreservationError, UpstreamProbeRequirements> {
  return yield* O.match(branch, {
    onNone: () => Effect.succeed(UPSTREAM_UNSET),
    onSome: Effect.fn("WorktreeRemovalService.inspectBranchUpstream")(function* (branchName) {
      const git = yield* Git;
      const upstream = yield* git
        .upstream(targetPath, branchName)
        .pipe(
          Effect.mapError(
            preservationFailure(
              GitCommand.upstream(branchName),
              "inspect-upstream",
              `Failed to inspect the upstream for ${branchName}.`,
              targetPath
            )
          )
        );
      if (O.isNone(upstream)) {
        return UPSTREAM_UNSET;
      }
      const ref = upstream.value;
      // Branch configuration keeps naming the upstream after `git fetch --prune`
      // drops the remote-tracking ref of a merged branch, so `<ref>..HEAD` would
      // be unresolvable; report it pruned instead of failing the inspection.
      const resolves = yield* refExists(
        targetPath,
        ref,
        "inspect-upstream",
        `Failed to resolve the upstream ${ref} for ${branchName}.`
      );
      return yield* Bool.match(resolves, {
        onFalse: () =>
          judgePruned(branchName).pipe(
            Effect.map((verdict): WorktreeUpstreamState => ({ _tag: "pruned", ref, verdict }))
          ),
        onTrue: () => Effect.succeed<WorktreeUpstreamState>({ _tag: "live", ref }),
      });
    }),
  });
});

const inspectUnpushed = Effect.fn("WorktreeRemovalService.inspectUnpushed")(function* (
  targetPath: string,
  branch: O.Option<string>,
  judgePruned: typeof judgePrunedUpstream = judgePrunedUpstream
): Effect.fn.Return<WorktreeUnpushedInspection, WorktreePreservationError, UpstreamProbeRequirements> {
  const defaultBranch = yield* resolveOriginDefaultBranch(targetPath);
  const baseExists = yield* refExists(
    targetPath,
    `${ORIGIN_REMOTE_PREFIX}${defaultBranch}`,
    "inspect-origin-main",
    `Failed to inspect origin/${defaultBranch}.`
  );
  const baseRange = Bool.match(baseExists, {
    onFalse: () => "HEAD",
    onTrue: () => `origin/${defaultBranch}..HEAD`,
  });
  const baseCount = yield* countCommits(targetPath, baseRange, "inspect-origin-main");
  const base = Bool.match(baseExists, {
    onFalse: O.none<string>,
    onTrue: () => O.some(`origin/${defaultBranch}`),
  });
  const upstream = yield* inspectUpstreamState(targetPath, branch, (branchName) =>
    judgePruned(targetPath, branchName, base, baseCount)
  );
  // A pruned upstream leaves nothing to count, so the default-branch range answers for it.
  const upstreamCount = yield* WorktreeUpstreamState.match(upstream, {
    unset: () => Effect.succeed(S.Natural.make(0)),
    pruned: () => Effect.succeed(baseCount),
    live: ({ ref }) => countCommits(targetPath, `${ref}..HEAD`, "inspect-upstream"),
  });
  return WorktreeUnpushedInspection.make({
    unpushed: baseCount > 0 || upstreamCount > 0,
    baseRange,
    upstream,
  });
});

const inspectUnpushedAsCommandError = Effect.fn("WorktreeRemovalService.inspectUnpushedAsCommandError")(function* (
  targetPath: string,
  branch: O.Option<string>
): Effect.fn.Return<WorktreeUnpushedInspection, WorktreeCommandError, UpstreamProbeRequirements> {
  // Doctor consumes only the count-derived boolean, so it needs no remote
  // merged-PR evidence. Removal retains the full probe for its receipt.
  return yield* inspectUnpushed(
    targetPath,
    branch,
    (): Effect.Effect<WorktreeUpstreamVerdict> => Effect.succeed({ _tag: "unverified" })
  ).pipe(
    Effect.mapError((error) =>
      WorktreeCommandError.make({
        message: error.message,
        ...O.getSomesStruct({ path: O.fromUndefinedOr(error.path) }),
        cause: error,
      })
    )
  );
});

const archiveStamp = (dateTime: DateTime.DateTime): string => {
  const pad = (part: keyof DateTime.DateTime.PartsWithWeekday): string =>
    Str.padStart(2, "0")(`${DateTime.getPartUtc(dateTime, part)}`);
  return `${DateTime.getPartUtc(dateTime, "year")}${pad("month")}${pad("day")}-${pad("hour")}${pad("minute")}${pad("second")}`;
};

const pathIsEqualOrWithin = (path: Path.Path, root: string, candidate: string): boolean => {
  const relative = path.relative(path.resolve(root), path.resolve(candidate));
  return (
    Str.isEmpty(relative) ||
    (!path.isAbsolute(relative) && !Str.Equivalence(relative, "..") && !Str.startsWith(`..${path.sep}`)(relative))
  );
};

const residueBaseRoot = Effect.fn("WorktreeRemovalService.residueBaseRoot")(function* (
  targetPath: string
): Effect.fn.Return<string, WorktreePreservationError, Path.Path> {
  const path = yield* Path.Path;
  const configured = yield* Config.option(Config.String(RESIDUE_ROOT_ENV)).pipe(
    Effect.mapError((cause) =>
      WorktreePreservationError.new("resolve-residue-root", `Could not read ${RESIDUE_ROOT_ENV}.`, { cause })
    )
  );
  const explicit = O.filter(configured, Str.isNonEmpty);
  let root: string;
  if (O.isSome(explicit)) {
    root = path.resolve(explicit.value);
  } else {
    const configuredHome = yield* Config.option(Config.String("HOME")).pipe(
      Effect.mapError((cause) =>
        WorktreePreservationError.new("resolve-residue-root", "HOME is required for the default residue root.", {
          cause,
        })
      )
    );
    const home = O.filter(configuredHome, Str.isNonEmpty);
    if (O.isNone(home)) {
      return yield* WorktreePreservationError.new(
        "resolve-residue-root",
        "HOME is required for the default residue root."
      );
    }
    root = path.join(path.resolve(home.value), ".cache", "beep", "worktree-residue");
  }

  if (pathIsEqualOrWithin(path, targetPath, root)) {
    return yield* WorktreePreservationError.new(
      "resolve-residue-root",
      `Refused residue root inside the retiring worktree: ${root}. Choose a path outside ${path.resolve(targetPath)}.`,
      { path: root }
    );
  }
  return root;
});

const isContainedRelativePath = (path: Path.Path, root: string, candidate: string): boolean => {
  const relative = path.relative(root, candidate);
  return Str.isNonEmpty(relative) && pathIsEqualOrWithin(path, root, candidate);
};

const copyUntrackedFiles = Effect.fn("WorktreeRemovalService.copyUntrackedFiles")(function* (
  targetPath: string,
  plan: WorktreeArchivePlan,
  untrackedFiles: ReadonlyArray<string>
): Effect.fn.Return<void, WorktreePreservationError, FileSystem.FileSystem | Path.Path> {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  for (const relativePath of untrackedFiles) {
    const source = path.join(targetPath, relativePath);
    const destination = path.join(plan.untrackedRoot, relativePath);
    if (!isContainedRelativePath(path, plan.untrackedRoot, destination)) {
      return yield* WorktreePreservationError.new(
        "copy-untracked-files",
        `Refused untracked path outside the residue root: ${relativePath}.`,
        { path: destination }
      );
    }
    yield* fs.makeDirectory(path.dirname(destination), { recursive: true }).pipe(
      Effect.mapError((cause) =>
        WorktreePreservationError.new("copy-untracked-files", `Could not prepare ${relativePath}.`, {
          cause,
          path: destination,
        })
      )
    );
    yield* fs.copy(source, destination).pipe(
      Effect.mapError((cause) =>
        WorktreePreservationError.new("copy-untracked-files", `Could not copy ${relativePath}.`, {
          cause,
          path: destination,
        })
      )
    );
  }
});

// Git-ignored `.beep` state is not in the tracked patch or the untracked list, so
// it would be deleted with the worktree (#2167). The entries residue-reap treats as
// owner material or protected bookkeeping are listed here and preserved below.
const listBeepMaterialEntries = Effect.fn("WorktreeRemovalService.listBeepMaterialEntries")(function* (
  targetPath: string
): Effect.fn.Return<ReadonlyArray<string>, WorktreePreservationError, FileSystem.FileSystem | Path.Path> {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = path.join(targetPath, ".beep");
  const present = yield* fs.exists(root).pipe(
    Effect.mapError((cause) =>
      WorktreePreservationError.new("inspect-residue", "Could not check the worktree's .beep directory.", {
        cause,
        path: root,
      })
    )
  );
  if (!present) return A.empty<string>();
  const entries = yield* fs.readDirectory(root).pipe(
    Effect.mapError((cause) =>
      WorktreePreservationError.new("inspect-residue", "Could not list the worktree's .beep directory.", {
        cause,
        path: root,
      })
    )
  );
  return A.sort(A.filter(entries, isRetainedCheckoutResidueName), Str.Order);
});

// Entries larger than this are copied and verified rather than renamed, so the
// fenced source stays intact until the copy is proven; a rename is used only on
// the same filesystem as the residue root.
const MATERIAL_RENAME_CAP_ENV = "BEEP_WORKTREE_MATERIAL_RENAME_CAP_BYTES";
const DEFAULT_MATERIAL_RENAME_CAP_BYTES = 64 * 1024 * 1024;

type MaterialTree = {
  readonly files: number;
  readonly bytes: number;
  readonly digest: Sha256Hex;
};

const materialError = (step: "preserve-beep-material" | "restore-beep-material", message: string, path: string) =>
  Effect.mapError((cause: unknown) => WorktreePreservationError.new(step, message, { cause, path }));

// The tree digest is the SHA-256 of one sorted line per path: its kind, plus a
// file's size and content SHA-256 or a link's target. `readLink` succeeds only on
// symbolic links, so they are recorded as links and never followed.
const describeMaterialTree = Effect.fn("WorktreeRemovalService.describeMaterialTree")(function* (
  step: "preserve-beep-material" | "restore-beep-material",
  root: string
): Effect.fn.Return<
  MaterialTree,
  WorktreePreservationError,
  FileSystem.FileSystem | Path.Path | SecureRandom.SecureRandom | Digest.Digest
> {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const describe = Effect.fnUntraced(function* (relative: string) {
    const absolute = Str.isEmpty(relative) ? root : path.join(root, relative);
    const label = Str.isEmpty(relative) ? "." : relative;
    const link = yield* fs.readLink(absolute).pipe(Effect.option);
    if (O.isSome(link)) return { line: `l ${label} ${link.value}`, bytes: 0, isFile: false, isDirectory: false };
    const info = yield* fs.stat(absolute).pipe(materialError(step, `Could not read ${label}.`, absolute));
    if (Str.Equivalence(info.type, "Directory"))
      return { line: `d ${label}`, bytes: 0, isFile: false, isDirectory: true };
    if (!Str.Equivalence(info.type, "File")) return { line: `o ${label}`, bytes: 0, isFile: false, isDirectory: false };
    const hasher = sha256.create();
    let bytes = 0;
    yield* Stream.runForEach(fs.stream(absolute), (chunk) =>
      Effect.sync(() => {
        hasher.update(chunk);
        bytes += chunk.byteLength;
      })
    ).pipe(materialError(step, `Could not read ${label}.`, absolute));
    const contentDigest = Sha256Hex.make(Hex.encode(hasher.digest()));
    return { line: `f ${label} ${bytes} ${contentDigest}`, bytes, isFile: true, isDirectory: false };
  });
  const top = yield* describe("");
  const relatives = top.isDirectory
    ? yield* Effect.map(
        fs.readDirectory(root, { recursive: true }).pipe(materialError(step, "Could not list the entry.", root)),
        (value) => A.sort(value, Str.Order)
      )
    : A.empty<string>();
  const forEach1 = yield* Effect.forEach(relatives, describe, { concurrency: 1 });
  const nodes = A.prepend(forEach1, top);
  const digest = yield* decodeSha256HexFromBytes(
    textEncoder.encode(
      A.join(
        A.map(nodes, (node) => node.line),
        "\n"
      )
    )
  ).pipe(materialError(step, "Could not hash the entry listing.", root));
  return {
    files: A.length(A.filter(nodes, (node) => node.isFile)),
    bytes: A.reduce(nodes, 0, (total, node) => total + node.bytes),
    digest,
  };
});

// A copy that keeps every symbolic link verbatim: the platform's recursive copy
// rewrites a relative link as an absolute one, which would point a restored lane
// back into the archive. A special file (socket, FIFO, device) is refused.
const copyMaterialTree: (
  step: "preserve-beep-material" | "restore-beep-material",
  source: string,
  destination: string
) => Effect.Effect<void, WorktreePreservationError, FileSystem.FileSystem | Path.Path> = Effect.fn(
  "WorktreeRemovalService.copyMaterialTree"
)(function* (step: "preserve-beep-material" | "restore-beep-material", source: string, destination: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const link = yield* fs.readLink(source).pipe(Effect.option);
  if (O.isSome(link)) {
    return yield* fs.symlink(link.value, destination).pipe(materialError(step, "Could not copy a link.", destination));
  }
  const info = yield* fs.stat(source).pipe(materialError(step, "Could not read the entry.", source));
  if (Str.Equivalence(info.type, "File")) {
    return yield* fs.copyFile(source, destination).pipe(materialError(step, "Could not copy a file.", destination));
  }
  if (!Str.Equivalence(info.type, "Directory")) {
    return yield* WorktreePreservationError.new(step, `Refused to copy the special file ${source}.`, { path: source });
  }
  yield* fs.makeDirectory(destination).pipe(materialError(step, "Could not create a directory.", destination));
  const children = yield* fs.readDirectory(source).pipe(materialError(step, "Could not list a directory.", source));
  yield* Effect.forEach(
    A.sort(children, Str.Order),
    (child) => copyMaterialTree(step, path.join(source, child), path.join(destination, child)),
    { concurrency: 1, discard: true }
  );
});

const sameMaterialTree = (left: MaterialTree, right: MaterialTree): boolean =>
  left.files === right.files && left.bytes === right.bytes && Str.Equivalence(left.digest, right.digest);

// Move one entry with proof: describe the source, rename it when it is within the
// cap and on the destination's filesystem, otherwise copy it, then describe the
// destination and refuse unless the two trees are identical.
const transferMaterialEntry = Effect.fn("WorktreeRemovalService.transferMaterialEntry")(function* (
  step: "preserve-beep-material" | "restore-beep-material",
  source: string,
  destination: string,
  destinationParent: string,
  renameCap: number,
  afterRename: () => Effect.Effect<void> = () => Effect.void
): Effect.fn.Return<
  MaterialTree,
  WorktreePreservationError,
  FileSystem.FileSystem | Path.Path | SecureRandom.SecureRandom | Digest.Digest
> {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const before = yield* describeMaterialTree(step, source);
  // The entry's own directory, not the entry: `stat` follows a symbolic link, and the
  // link (which is what a rename moves) lives on its parent's filesystem.
  const sourceParent = path.dirname(source);
  const sourceDevice = yield* fs
    .stat(sourceParent)
    .pipe(materialError(step, "Could not read the entry's directory.", sourceParent));
  const parentDevice = yield* fs
    .stat(destinationParent)
    .pipe(materialError(step, "Could not read the destination directory.", destinationParent));
  const rename = before.bytes <= renameCap && sourceDevice.dev === parentDevice.dev;
  yield* rename
    ? fs
        .rename(source, destination)
        .pipe(
          materialError(step, "Could not move the entry.", destination),
          Effect.tap(afterRename),
          Effect.uninterruptible
        )
    : copyMaterialTree(step, source, destination);
  const after = yield* describeMaterialTree(step, destination);
  if (!sameMaterialTree(before, after)) {
    return yield* WorktreePreservationError.new(
      step,
      `The entry at ${destination} does not match its source (digest ${after.digest}, expected ${before.digest}).`,
      { path: destination }
    );
  }
  return before;
});

const materialRenameCap = Config.Int(MATERIAL_RENAME_CAP_ENV).pipe(
  Config.withDefault(DEFAULT_MATERIAL_RENAME_CAP_BYTES)
);

const preserveBeepMaterial = Effect.fn("WorktreeRemovalService.preserveBeepMaterial")(function* (
  targetPath: string,
  plan: WorktreeArchivePlan,
  materialEntries: ReadonlyArray<string>,
  rollback: Ref.Ref<
    ReadonlyArray<
      Effect.Effect<void, WorktreePreservationError, FileSystem.FileSystem | Path.Path | SecureRandom.SecureRandom>
    >
  >
): Effect.fn.Return<
  ReadonlyArray<WorktreeBeepMaterialEntry>,
  WorktreePreservationError,
  FileSystem.FileSystem | Path.Path | SecureRandom.SecureRandom | Digest.Digest
> {
  if (A.isReadonlyArrayEmpty(materialEntries)) return A.empty<WorktreeBeepMaterialEntry>();
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const renameCap = yield* materialRenameCap.pipe(
    Effect.mapError((cause) =>
      WorktreePreservationError.new("preserve-beep-material", `Could not read ${MATERIAL_RENAME_CAP_ENV}.`, { cause })
    )
  );
  yield* fs
    .makeDirectory(plan.materialRoot, { recursive: true })
    .pipe(materialError("preserve-beep-material", "Could not create the .beep material directory.", plan.materialRoot));
  return yield* Effect.forEach(
    materialEntries,
    (name) =>
      transferMaterialEntry(
        "preserve-beep-material",
        path.join(targetPath, ".beep", name),
        path.join(plan.materialRoot, name),
        plan.materialRoot,
        renameCap,
        () =>
          Ref.update(
            rollback,
            A.prepend(
              Effect.gen(function* () {
                const source = path.join(plan.materialRoot, name);
                const destination = path.join(targetPath, ".beep", name);
                // This is the lane's newest data, even if a writer changed it after
                // the move. Return it without requiring the pre-move digest.
                yield* fs
                  .rename(source, destination)
                  .pipe(
                    materialError(
                      "preserve-beep-material",
                      `Could not roll back the moved material at ${source}.`,
                      source
                    )
                  );
              })
            )
          )
      ).pipe(Effect.map((tree) => WorktreeBeepMaterialEntry.make({ name, ...tree }))),
    { concurrency: 1 }
  );
});

/**
 * Move an archived lane's `.beep` material back into a restored checkout.
 *
 * **Details**
 *
 * The exact inverse of the capture: each entry the manifest lists moves from
 * `<residueRoot>/beep-material/<name>` to `<restorePath>/.beep/<name>` under the
 * same rename cap and same-filesystem rule, and is refused unless its tree
 * matches the recorded files, bytes and digest. A destination that already
 * exists is refused rather than merged.
 *
 * **Example** (Build the restore effect)
 *
 * ```ts
 * import { restoreBeepMaterial } from "@beep/repo-cli/commands/Worktree"
 * import * as Effect from "effect/Effect";
 * console.log(Effect.isEffect(Effect.succeed(restoreBeepMaterial))) // true
 * ```
 *
 * @param manifest - The residue manifest of the archived lane.
 * @param restorePath - The checkout restored from the manifest's archive ref.
 * @returns The entries restored, as the manifest recorded them.
 * @category commands
 * @since 0.0.0
 */
export const restoreBeepMaterial = Effect.fn("WorktreeRemovalService.restoreBeepMaterial")(function* (
  manifest: WorktreeResidueManifest,
  restorePath: string
): Effect.fn.Return<
  ReadonlyArray<WorktreeBeepMaterialEntry>,
  WorktreePreservationError,
  FileSystem.FileSystem | Path.Path | SecureRandom.SecureRandom | Digest.Digest
> {
  if (A.isReadonlyArrayEmpty(manifest.materialEntries)) return manifest.materialEntries;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const renameCap = yield* materialRenameCap.pipe(
    Effect.mapError((cause) =>
      WorktreePreservationError.new("restore-beep-material", `Could not read ${MATERIAL_RENAME_CAP_ENV}.`, { cause })
    )
  );
  const beepRoot = path.join(restorePath, ".beep");
  yield* fs
    .makeDirectory(beepRoot, { recursive: true })
    .pipe(materialError("restore-beep-material", "Could not create the restored .beep directory.", beepRoot));
  yield* Effect.forEach(
    manifest.materialEntries,
    Effect.fnUntraced(function* (entry) {
      const destination = path.join(beepRoot, entry.name);
      if (
        !Str.Equivalence(path.basename(entry.name), entry.name) ||
        !isContainedRelativePath(path, beepRoot, destination)
      ) {
        return yield* WorktreePreservationError.new(
          "restore-beep-material",
          `Refused invalid material entry name: ${entry.name}.`,
          { path: destination }
        );
      }
      const link = yield* fs.readLink(destination).pipe(Effect.option);
      const occupied =
        O.isSome(link) ||
        (yield* fs
          .exists(destination)
          .pipe(materialError("restore-beep-material", "Could not check the restore destination.", destination)));
      if (occupied) {
        return yield* WorktreePreservationError.new(
          "restore-beep-material",
          `Refused to restore .beep/${entry.name}: ${destination} already exists.`,
          { path: destination }
        );
      }
      const source = path.join(manifest.residueRoot, "beep-material", entry.name);
      const restored = yield* describeMaterialTree("restore-beep-material", source);
      if (!sameMaterialTree(restored, entry)) {
        return yield* WorktreePreservationError.new(
          "restore-beep-material",
          `The archived .beep/${entry.name} no longer matches its manifest (digest ${restored.digest}, recorded ${entry.digest}).`,
          { path: source }
        );
      }
    }),
    { concurrency: 1, discard: true }
  );
  // Every source and destination passes preflight before the first transfer.
  yield* Effect.forEach(
    manifest.materialEntries,
    (entry) =>
      transferMaterialEntry(
        "restore-beep-material",
        path.join(manifest.residueRoot, "beep-material", entry.name),
        path.join(beepRoot, entry.name),
        beepRoot,
        renameCap
      ),
    { concurrency: 1, discard: true }
  );
  return manifest.materialEntries;
});

const preserveResidue = Effect.fn("WorktreeRemovalService.preserveResidue")(function* (
  request: WorktreeRemovalRequest,
  head: GitObjectId,
  reason: WorktreeResidueReasonType,
  upstream: WorktreeUpstreamState,
  trackedPatch: string,
  untrackedFiles: ReadonlyArray<string>,
  materialEntries: ReadonlyArray<string>,
  baseRoot: string
): Effect.fn.Return<WorktreeResidueManifest, WorktreePreservationError, WorktreeRemovalServiceRequirements> {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const now = yield* DateTime.now;
  const archivedAt = DateTime.formatIso(now);
  const mainCheckout = path.resolve(request.mainCheckout);
  const repositoryDigest = yield* decodeSha256HexFromBytes(textEncoder.encode(mainCheckout)).pipe(
    Effect.mapError((cause) =>
      WorktreePreservationError.new("prepare-residue", "Could not hash the repository identity.", {
        cause,
        path: mainCheckout,
      })
    )
  );
  const repositoryHash = yield* decodeWorktreeRepositoryHash(Str.slice(0, 12)(repositoryDigest)).pipe(
    Effect.mapError((cause) =>
      WorktreePreservationError.new("prepare-residue", "Could not derive the short repository identity.", {
        cause,
        path: mainCheckout,
      })
    )
  );
  const plan = worktreeArchivePlan(
    path,
    baseRoot,
    path.basename(mainCheckout),
    repositoryHash,
    request.name,
    archiveStamp(now)
  );
  if (!isContainedRelativePath(path, baseRoot, plan.residueRoot)) {
    return yield* WorktreePreservationError.new(
      "prepare-residue",
      "Refused an archive destination outside the configured residue root.",
      { path: plan.residueRoot }
    );
  }

  const git = yield* Git;
  const archiveInvocation = GitCommand.updateRef(plan.archiveRef, { create: head });
  // `updateRef` runs `check-ref-format` first and refuses an invalid name before writing;
  // the refusal keeps its own message, and a create that loses the race keeps the other.
  yield* git
    .updateRef(request.mainCheckout, plan.archiveRef, { create: head })
    .pipe(
      Effect.mapError((error) =>
        isRefusal(error)
          ? preservationFailure(
              GitCommand.checkRefFormat(plan.archiveRef),
              "create-archive-ref",
              `Archive ref ${plan.archiveRef} was not accepted by git check-ref-format.`
            )(error)
          : preservationFailure(
              archiveInvocation,
              "create-archive-ref",
              `Could not create archive ref ${plan.archiveRef}.`
            )(error)
      )
    );
  yield* fs.makeDirectory(plan.residueRoot, { recursive: true }).pipe(
    Effect.mapError((cause) =>
      WorktreePreservationError.new("prepare-residue", "Could not create the residue directory.", {
        cause,
        path: plan.residueRoot,
      })
    )
  );

  const patchPath = Str.isEmpty(trackedPatch) ? O.none<string>() : O.some(plan.patchPath);
  if (O.isSome(patchPath)) {
    yield* fs.writeFileString(patchPath.value, trackedPatch).pipe(
      Effect.mapError((cause) =>
        WorktreePreservationError.new("write-tracked-patch", "Could not write the tracked binary patch.", {
          cause,
          path: patchPath.value,
        })
      )
    );
  }
  yield* copyUntrackedFiles(request.targetPath, plan, untrackedFiles);
  const rollback = yield* Ref.make<
    ReadonlyArray<
      Effect.Effect<void, WorktreePreservationError, FileSystem.FileSystem | Path.Path | SecureRandom.SecureRandom>
    >
  >([]);
  // The journal is independent of manifest.json: a failed capture or manifest write
  // restores every renamed entry before restoreFencedCheckout puts the lane back.
  return yield* Effect.gen(function* () {
    const preservedMaterial = yield* preserveBeepMaterial(request.targetPath, plan, materialEntries, rollback);

    const manifest = WorktreeResidueManifest.make({
      name: request.name,
      branch: request.branch,
      head,
      archivedAt,
      archiveRef: plan.archiveRef,
      repositoryHash,
      patchPath,
      untrackedFiles,
      materialEntries: preservedMaterial,
      residueRoot: plan.residueRoot,
      reason,
      upstream,
    });
    const manifestJson = yield* encodeResidueManifest(manifest).pipe(
      Effect.mapError((cause) =>
        WorktreePreservationError.new("write-manifest", "Could not encode the residue manifest.", {
          cause,
          path: plan.manifestPath,
        })
      )
    );
    yield* fs.writeFileString(plan.manifestPath, `${manifestJson}\n`).pipe(
      Effect.mapError((cause) =>
        WorktreePreservationError.new("write-manifest", "Could not write the residue manifest.", {
          cause,
          path: plan.manifestPath,
        })
      )
    );
    return manifest;
  }).pipe(
    Effect.catchCause(
      Effect.fnUntraced(function* (cause) {
        const got = yield* Ref.get(rollback);
        const restored = yield* Effect.forEach(got, Effect.exit, { concurrency: 1 });
        const cleanup = [
          fs
            .remove(plan.manifestPath, { force: true })
            .pipe(materialError("preserve-beep-material", "Could not remove the failed manifest.", plan.manifestPath)),
        ];
        // Failed moves remain recoverable in materialRoot. Only copied entries
        // remain when every journal step succeeded; their originals never moved.
        if (A.every(restored, Exit.isSuccess)) {
          cleanup.push(
            fs
              .remove(plan.materialRoot, { recursive: true, force: true })
              .pipe(
                materialError(
                  "preserve-beep-material",
                  "Could not remove the rolled-back material copy.",
                  plan.materialRoot
                )
              )
          );
        }
        const cleaned = yield* Effect.forEach(cleanup, Effect.exit, { concurrency: 1 });
        const failures = A.filter([...restored, ...cleaned], Exit.isFailure);
        const combined = A.reduce(failures, cause, (original, result) => Cause.combine(original, result.cause));
        if (A.isReadonlyArrayNonEmpty(failures)) {
          const messages = A.flatMap([cause, ...A.map(failures, (failure) => failure.cause)], (reason) =>
            A.map(Cause.prettyErrors(reason), (error) => error.message)
          );
          return yield* WorktreePreservationError.new(
            "preserve-beep-material",
            `${A.join(messages, "; ")} Recovery material is retained at ${plan.materialRoot}.`,
            { cause: combined, path: plan.materialRoot }
          );
        }
        return yield* Effect.failCause(cause);
      })
    ),
    Effect.uninterruptible
  );
});

const removalFenceRefusal = (request: WorktreeRemovalRequest) => () =>
  WorktreeCommandError.make({
    message:
      "Removal target must be an exact registered worktree beneath a declared worktree root (managed, nested, T3 or fleet roots registry) with the same Git common directory.",
    path: request.targetPath,
  });

// A lane sits directly under one of its clone's worktree roots: the sibling
// `-worktrees` directory, the Claude Code nested root, the T3 Code root, or a
// root the fleet roots registry lists. A root only says where a lane may sit;
// registration and the Git common directory decide whether it is one.
const rootedRemovalCandidates = Effect.fnUntraced(function* (request: WorktreeRemovalRequest) {
  const path = yield* Path.Path;
  const target = path.resolve(request.targetPath);
  const roots = yield* resolveWorktreeRemovalRoots(request.mainCheckout);
  const named = isWorktreeRemovalName(request.name)
    ? worktreeRemovalCandidates({ path, roots, name: request.name })
    : A.empty<{ readonly root: WorktreeRemovalRoot; readonly target: string }>();
  const candidates = A.filter(named, (candidate) => candidate.target === target);
  if (!A.isReadonlyArrayNonEmpty(candidates) || target === path.resolve(request.mainCheckout)) {
    return yield* removalFenceRefusal(request)();
  }
  return candidates;
});

// The real target must still be `<root>/<name>` for one admitting root once
// symbolic links resolve. Returns the canonical target.
const canonicalRootedTarget = Effect.fnUntraced(function* (
  request: WorktreeRemovalRequest,
  candidates: ReadonlyArray<{ readonly root: WorktreeRemovalRoot }>
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const invalid = removalFenceRefusal(request);
  const canonicalTarget = yield* fs.realPath(path.resolve(request.targetPath)).pipe(Effect.mapError(invalid));
  const canonicalRoots = yield* Effect.forEach(
    candidates,
    (candidate) => fs.realPath(candidate.root.path).pipe(Effect.option),
    { concurrency: 1 }
  );
  if (!A.some(A.getSomes(canonicalRoots), (root) => canonicalTarget === path.join(root, request.name))) {
    return yield* invalid();
  }
  return canonicalTarget;
});

// The target must share the clone's Git common directory and never be the
// primary checkout: that one is registered and shares the common directory, and
// a root that happens to hold it (a fleet root over the projects directory)
// must not make the clone itself removable.
const assertSameCommonDirectory = Effect.fnUntraced(function* (
  request: WorktreeRemovalRequest,
  canonicalTarget: string
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const git = yield* Git;
  const invalid = removalFenceRefusal(request);
  const expectedCommon = yield* git
    .commonDir(request.mainCheckout)
    .pipe(
      Effect.mapError(
        adaptGitKitError(GitCommand.commonDir(), worktreeGitErrorAdapter("Could not resolve the owning Git directory."))
      )
    );
  const targetCommon = yield* git
    .commonDir(path.resolve(request.targetPath))
    .pipe(
      Effect.mapError(
        adaptGitKitError(GitCommand.commonDir(), worktreeGitErrorAdapter("Could not resolve the target Git directory."))
      )
    );
  const expectedReal = yield* fs.realPath(Str.trim(expectedCommon)).pipe(Effect.mapError(invalid));
  const targetReal = yield* fs.realPath(Str.trim(targetCommon)).pipe(Effect.mapError(invalid));
  const primaryReal = yield* fs.realPath(request.mainCheckout).pipe(Effect.mapError(invalid));
  const primaries = [primaryReal, path.dirname(expectedReal)];
  if (expectedReal !== targetReal || A.contains(primaries, canonicalTarget)) {
    return yield* invalid();
  }
});

const validateRemovalRequest = Effect.fn("WorktreeRemovalService.validateRemovalRequest")(function* (
  request: WorktreeRemovalRequest
): Effect.fn.Return<
  O.Option<string>,
  WorktreeCommandError,
  FileSystem.FileSystem | Path.Path | SecureRandom.SecureRandom | ChildProcessSpawner.ChildProcessSpawner | Git
> {
  if (!request.archive && request.deleteBranch) {
    return yield* WorktreeCommandError.make({
      message: "--delete-branch requires --archive so branch deletion cannot discard unreachable commits.",
      path: request.targetPath,
    });
  }
  const path = yield* Path.Path;
  const invalid = removalFenceRefusal(request);
  const target = path.resolve(request.targetPath);
  const candidates = yield* rootedRemovalCandidates(request);
  const git = yield* Git;
  const gitEntries = yield* git
    .worktreeList(request.mainCheckout)
    .pipe(
      Effect.mapError(
        adaptGitKitError(
          GitCommand.worktreeList(),
          worktreeGitErrorAdapter("Could not revalidate worktree registration."),
          O.some(invalid)
        )
      )
    );
  if (!A.some(worktreeListEntriesFromGit(gitEntries), (entry) => path.resolve(entry.path) === target)) {
    return yield* invalid();
  }
  const canonicalTarget = yield* canonicalRootedTarget(request, candidates);
  yield* assertSameCommonDirectory(request, canonicalTarget);
  return registeredLockReason(gitEntries, path.resolve, target);
});

const makeRemovalReceipt = (
  request: WorktreeRemovalRequest,
  reason: WorktreeResidueReasonType,
  manifest: O.Option<WorktreeResidueManifest>,
  branchDeleted: boolean,
  unpushedInspection: O.Option<WorktreeUnpushedInspection>,
  idleTerminalShells: ReadonlyArray<number>,
  inotifyWatchers: ReadonlyArray<WorktreeInotifyWatcher>,
  attemptJournals: O.Option<AttemptJournalExport>
): WorktreeRemovalReceipt =>
  WorktreeRemovalReceipt.make({
    targetPath: request.targetPath,
    branch: request.branch,
    reason,
    manifest,
    branchDeleted,
    unpushedInspection,
    idleTerminalShells,
    inotifyWatchers,
    attemptJournals,
  });

// `.beep/yeet` is not retained material (residue-reap classes it as job state),
// so the lane's attempt journals would be deleted with the checkout (PERIL-11).
// They are filed in the workstation store first; a failed export refuses the
// removal before anything is deleted (decision D18: a copy failure blocks deletion).
const journalStoreFailure = (error: AttemptJournalStoreError): WorktreePreservationError =>
  WorktreePreservationError.new("export-attempt-journals", error.message, {
    cause: error,
    ...O.getSomesStruct({ path: O.fromUndefinedOr(error.path) }),
  });

// The store location is resolved and validated against the checkout at its
// ORIGINAL path, before any rename: a store under that path (lexically or through
// a symbolic link) is refused while there is still nothing to restore, so writing
// it later can never recreate the vacated lane path.
const locateAttemptJournals = Effect.fn("WorktreeRemovalService.locateAttemptJournals")(function* (
  checkout: string
): Effect.fn.Return<AttemptJournalStoreLocation, WorktreePreservationError, AttemptJournalStore> {
  const store = yield* AttemptJournalStore;
  return yield* store.locate(checkout).pipe(Effect.mapError(journalStoreFailure));
});

const exportAttemptJournals = Effect.fn("WorktreeRemovalService.exportAttemptJournals")(function* (
  checkout: string,
  location: AttemptJournalStoreLocation
): Effect.fn.Return<O.Option<AttemptJournalExport>, WorktreePreservationError, AttemptJournalStore> {
  const store = yield* AttemptJournalStore;
  return yield* store.retainAt(checkout, location).pipe(Effect.mapError(journalStoreFailure));
});

const REMOVAL_STATUS_OPTIONS = { untrackedFiles: "all", ignoreSubmodules: "none" } as const;

const inspectRemovalChanges = Effect.fn("WorktreeRemovalService.inspectRemovalChanges")(function* <Error>(
  targetPath: string,
  adapter: GitCommandErrorAdapter<Error>
): Effect.fn.Return<ReadonlyArray<string>, Error, Git> {
  const git = yield* Git;
  return yield* git.status(targetPath, REMOVAL_STATUS_OPTIONS).pipe(
    Effect.mapBoth({
      onFailure: adaptGitKitError(GitCommand.status(REMOVAL_STATUS_OPTIONS), adapter),
      onSuccess: A.map((entry) => entry.toLine({ renames: "arrow" })),
    })
  );
});

const DIRTY_SUBMODULE_SCRIPT =
  'status=$(git status --porcelain --untracked-files=all --ignore-submodules=all) || exit $?; test -z "$status" || printf "%s\\0" "$displaypath"';

const assertNoDirtySubmodules = Effect.fn("WorktreeRemovalService.assertNoDirtySubmodules")(function* (
  request: WorktreeRemovalRequest
): Effect.fn.Return<void, WorktreePreservationError, Path.Path | ChildProcessSpawner.ChildProcessSpawner | Git> {
  const path = yield* Path.Path;
  const git = yield* Git;
  yield* git
    .submoduleStatus(request.targetPath, { recursive: true })
    .pipe(
      Effect.mapError(
        preservationFailure(
          GitCommand.submoduleStatus([], true),
          "inspect-submodules",
          "Failed to inspect recursive submodule state.",
          request.targetPath
        )
      )
    );
  // `--quiet` keeps git's own `Entering '<path>'` lines off stdout, where the NUL
  // parse below would read them as a dirty submodule.
  const patient = yield* patientGit;
  const dirtySubmoduleOutput = yield* patient
    .submoduleForeach(request.targetPath, DIRTY_SUBMODULE_SCRIPT, { recursive: true, quiet: true })
    .pipe(
      Effect.mapError(
        preservationFailure(
          GitCommand.submoduleForeach(DIRTY_SUBMODULE_SCRIPT, true, true),
          "inspect-submodules",
          "Failed to inspect initialized submodules for uncommitted work.",
          request.targetPath
        )
      )
    );
  const dirtySubmodule = A.head(A.filter(Str.split(dirtySubmoduleOutput, "\0"), Str.isNonEmpty));
  if (O.isSome(dirtySubmodule)) {
    const submodulePath = path.join(request.targetPath, dirtySubmodule.value);
    return yield* WorktreePreservationError.new(
      "inspect-submodules",
      `Submodule ${dirtySubmodule.value} has uncommitted work; commit or clean it before retrying archive retirement.`,
      { path: submodulePath }
    );
  }
});

const inspectArchiveHead = Effect.fn("WorktreeRemovalService.inspectArchiveHead")(function* (
  request: WorktreeRemovalRequest
): Effect.fn.Return<
  GitObjectId,
  WorktreePreservationError,
  SecureRandom.SecureRandom | ChildProcessSpawner.ChildProcessSpawner | Git
> {
  return yield* resolveHeadObjectId(request.targetPath, "inspect-head");
});

const RESIDUE_PATCH_OPTIONS = { base: "HEAD", binary: true } as const;

// The tracked patch was read unbounded before W7. It now runs on its own instance with a
// 512 MiB ceiling and the patient timeout: a larger patch fails the retirement closed
// (kind `truncated`, the checkout stays), never a silently partial residue.
const RESIDUE_PATCH_GIT_OPTIONS = GitOptions.make({
  maxOutputBytes: 512 * 1024 * 1024,
  timeout: PATIENT_GIT_OPTIONS.timeout,
});

const captureAndPreserveResidue = Effect.fn("WorktreeRemovalService.captureAndPreserveResidue")(function* (
  request: WorktreeRemovalRequest,
  head: GitObjectId,
  reason: WorktreeResidueReasonType,
  upstream: WorktreeUpstreamState,
  materialEntries: ReadonlyArray<string>
): Effect.fn.Return<WorktreeResidueManifest, WorktreePreservationError, WorktreeRemovalServiceRequirements> {
  const baseRoot = yield* residueBaseRoot(request.targetPath);
  const residueGit = yield* Git.makeWith(RESIDUE_PATCH_GIT_OPTIONS);
  const trackedPatch = yield* residueGit
    .diffPatch(request.targetPath, RESIDUE_PATCH_OPTIONS)
    .pipe(
      Effect.mapError(
        preservationFailure(
          GitCommand.diffPatch(RESIDUE_PATCH_OPTIONS),
          "inspect-residue",
          "Failed to capture tracked worktree residue.",
          request.targetPath
        )
      )
    );
  const untrackedFiles = yield* collectUntrackedPaths(
    request.targetPath,
    preservationErrorAdapter("inspect-residue", "Failed to list untracked worktree residue.", request.targetPath)
  );
  return yield* preserveResidue(
    request,
    head,
    reason,
    upstream,
    trackedPatch,
    untrackedFiles,
    materialEntries,
    baseRoot
  );
});

const preserveArchiveResidue = Effect.fn("WorktreeRemovalService.preserveArchiveResidue")(function* (
  request: WorktreeRemovalRequest,
  head: GitObjectId,
  reason: WorktreeResidueReasonType,
  upstream: WorktreeUpstreamState,
  needsPreservation: boolean,
  materialEntries: ReadonlyArray<string>
): Effect.fn.Return<O.Option<WorktreeResidueManifest>, WorktreePreservationError, WorktreeRemovalServiceRequirements> {
  return yield* Bool.match(needsPreservation, {
    onFalse: () => Effect.succeed(O.none<WorktreeResidueManifest>()),
    onTrue: () => captureAndPreserveResidue(request, head, reason, upstream, materialEntries).pipe(Effect.asSome),
  });
});

type ArchiveRemovalPlan = {
  readonly reason: WorktreeResidueReasonType;
  readonly manifest: O.Option<WorktreeResidueManifest>;
  readonly unpushedInspection: WorktreeUnpushedInspection;
};

const planArchiveRemoval = Effect.fn("WorktreeRemovalService.planArchiveRemoval")(function* (
  request: WorktreeRemovalRequest,
  head: GitObjectId,
  dirty: boolean
): Effect.fn.Return<ArchiveRemovalPlan, WorktreePreservationError, WorktreeRemovalServiceRequirements> {
  const unpushedInspection = yield* inspectUnpushed(request.targetPath, request.branch);
  const reason = worktreeResidueReason(dirty, unpushedInspection.unpushed);
  // Material alone is enough to preserve a residue root: a clean, merged lane
  // still carries git-ignored `.beep` state its removal would delete.
  const materialEntries = yield* listBeepMaterialEntries(request.targetPath);
  const manifest = yield* preserveArchiveResidue(
    request,
    head,
    reason,
    unpushedInspection.upstream,
    dirty || unpushedInspection.unpushed || A.isReadonlyArrayNonEmpty(materialEntries),
    materialEntries
  );
  return { reason, manifest, unpushedInspection };
});

const removeWorktree = Effect.fn("WorktreeRemovalService.removeWorktree")(function* (
  request: WorktreeRemovalRequest,
  allowDirtyRemoval: boolean
): Effect.fn.Return<
  void,
  WorktreeCommandError,
  FileSystem.FileSystem | Path.Path | SecureRandom.SecureRandom | ChildProcessSpawner.ChildProcessSpawner | Git
> {
  yield* validateRemovalRequest(request);
  // Removal deletes the whole checkout (node_modules included), so it gets the patient timeout.
  const patient = yield* patientGit;
  yield* patient
    .worktreeRemove(request.mainCheckout, request.targetPath, { force: allowDirtyRemoval })
    .pipe(
      Effect.mapError(
        adaptGitKitError(
          GitCommand.worktreeRemove(request.targetPath, allowDirtyRemoval),
          worktreeGitErrorAdapter("Failed to remove the git worktree.")
        )
      )
    );
});

const FENCE_LOCK_REASON_PREFIX = "beep worktree retirement fenced this checkout at ";

const registeredLockReason = (
  entries: ReadonlyArray<GitWorktreeEntry>,
  resolve: (path: string) => string,
  target: string
): O.Option<string> =>
  A.findFirst(entries, (entry) => resolve(entry.path) === target).pipe(
    O.flatMap((entry) => O.fromUndefinedOr(entry.locked))
  );

const lockFencedWorktree = Effect.fn("WorktreeRemovalService.lockFencedWorktree")(function* (
  request: WorktreeRemovalRequest,
  reason: string
): Effect.fn.Return<void, WorktreeCommandError, Git | Path.Path> {
  const git = yield* Git;
  const path = yield* Path.Path;
  const target = path.resolve(request.targetPath);
  yield* git
    .worktreeLock(request.mainCheckout, target, { reason })
    .pipe(
      Effect.mapError(
        adaptGitKitError(
          GitCommand.worktreeLock(target, reason),
          worktreeGitErrorAdapter(`Failed to lock ${request.targetPath} against pruning before fencing it.`)
        )
      )
    );
});

const unlockFencedWorktree = Effect.fn("WorktreeRemovalService.unlockFencedWorktree")(function* (
  request: WorktreeRemovalRequest
): Effect.fn.Return<void, WorktreeCommandError, Git | Path.Path> {
  const git = yield* Git;
  const path = yield* Path.Path;
  const target = path.resolve(request.targetPath);
  yield* git
    .worktreeUnlock(request.mainCheckout, target)
    .pipe(
      Effect.mapError(
        adaptGitKitError(
          GitCommand.worktreeUnlock(target),
          worktreeGitErrorAdapter(`Failed to unlock ${request.targetPath}; run git worktree unlock on it.`)
        )
      )
    );
});

const currentLockReason = Effect.fn("WorktreeRemovalService.currentLockReason")(function* (
  request: WorktreeRemovalRequest
): Effect.fn.Return<O.Option<string>, WorktreeCommandError, Git | Path.Path> {
  const git = yield* Git;
  const path = yield* Path.Path;
  const entries = yield* git
    .worktreeList(request.mainCheckout)
    .pipe(
      Effect.mapError(
        adaptGitKitError(
          GitCommand.worktreeList(),
          worktreeGitErrorAdapter(`Could not read the lock on ${request.targetPath}.`)
        )
      )
    );
  return registeredLockReason(entries, path.resolve, path.resolve(request.targetPath));
});

const unlockUnlessAlreadyLifted = (request: WorktreeRemovalRequest) =>
  unlockFencedWorktree(request).pipe(
    Effect.catch((unlockFailure) =>
      currentLockReason(request).pipe(
        Effect.flatMap(
          O.match({
            onNone: () => Effect.void,
            onSome: () => Effect.fail(unlockFailure),
          })
        )
      )
    )
  );

const liftLockWhen = Effect.fn("WorktreeRemovalService.liftLockWhen")(function* (
  request: WorktreeRemovalRequest,
  lifts: (reason: string) => boolean
): Effect.fn.Return<void, WorktreeCommandError, Git | Path.Path> {
  const reason = yield* currentLockReason(request);
  yield* O.match(O.filter(reason, lifts), {
    onNone: () => Effect.void,
    onSome: () => unlockUnlessAlreadyLifted(request),
  });
});

const liftRegisteredLock = (request: WorktreeRemovalRequest) => liftLockWhen(request, () => true);

const releaseOwnedFenceLock = (request: WorktreeRemovalRequest, ownedLock: O.Option<string>) =>
  O.match(ownedLock, {
    onNone: () => Effect.void,
    onSome: (owned) => liftLockWhen(request, (reason) => reason === owned),
  });

const assertRegistrationSurvivedFence = Effect.fn("WorktreeRemovalService.assertRegistrationSurvivedFence")(function* (
  request: WorktreeRemovalRequest,
  adminDir: string
): Effect.fn.Return<void, WorktreeCommandError, FileSystem.FileSystem> {
  const fs = yield* FileSystem.FileSystem;
  const survived = yield* fs.exists(adminDir).pipe(Effect.orElseSucceed(() => false));
  yield* Bool.match(survived, {
    onTrue: () => Effect.void,
    onFalse: () =>
      Effect.fail(
        WorktreeCommandError.make({
          message: `The git registration of ${request.targetPath} (${adminDir}) was removed while the checkout was fenced: a git worktree prune that began before the fence lock deleted it. The checkout is restored, but git no longer tracks it; register it again with git worktree add or remove it by hand.`,
          path: request.targetPath,
        })
      ),
  });
});

const refuseConcurrentFence = (request: WorktreeRemovalRequest, existingLock: O.Option<string>) =>
  O.match(O.filter(existingLock, Str.startsWith(FENCE_LOCK_REASON_PREFIX)), {
    onNone: () => Effect.void,
    onSome: (reason) =>
      Effect.fail(
        WorktreeCommandError.make({
          message: `${request.targetPath} is locked by another retirement's fence (${reason}). If no retirement is running, put that fenced copy back at ${request.targetPath}, run git worktree unlock on it and retry.`,
          path: request.targetPath,
        })
      ),
  });

const pruneWorktreeMetadata = Effect.fn("WorktreeRemovalService.pruneWorktreeMetadata")(function* (
  mainCheckout: string
): Effect.fn.Return<void, WorktreeCommandError, Git> {
  const git = yield* Git;
  yield* git
    .worktreePrune(mainCheckout)
    .pipe(
      Effect.mapError(
        adaptGitKitError(GitCommand.worktreePrune(), worktreeGitErrorAdapter("Failed to prune git worktree metadata."))
      )
    );
});

const deleteArchivedBranch = Effect.fn("WorktreeRemovalService.deleteArchivedBranch")(function* (
  request: WorktreeRemovalRequest,
  head: GitObjectId
): Effect.fn.Return<boolean, WorktreeCommandError, Git> {
  const git = yield* Git;
  const branch = O.filter(request.branch, () => request.deleteBranch);
  return yield* O.match(branch, {
    onNone: () => Effect.succeed(false),
    onSome: (branchName) =>
      git
        .updateRef(request.mainCheckout, `refs/heads/${branchName}`, { delete: head })
        .pipe(
          Effect.mapError(
            adaptGitKitError(
              GitCommand.updateRef(`refs/heads/${branchName}`, { delete: head }),
              worktreeGitErrorAdapter(
                `Failed to delete archived branch ${branchName}: it no longer points at the archived head ${head}.`
              )
            )
          ),
          Effect.as(true)
        ),
  });
});

const assertAuthorizedHead = Effect.fnUntraced(function* (
  request: WorktreeRemovalRequest,
  head: string
): Effect.fn.Return<void, WorktreeCommandError, never> {
  const expected = request.expectedHead;
  if (O.isSome(expected) && !Str.Equivalence(head, expected.value)) {
    return yield* WorktreeCommandError.make({
      message: `Refusing to remove ${request.targetPath}: HEAD ${head} is not the authorized ${expected.value}; the checkout changed after its removal was decided.`,
    });
  }
});

const removeLegacyWorktree = Effect.fn("WorktreeRemovalService.removeLegacyWorktree")(function* (
  request: WorktreeRemovalRequest
): Effect.fn.Return<
  WorktreeRemovalReceipt,
  WorktreeCommandError | WorktreeDirtyError | WorktreePreservationError,
  | FileSystem.FileSystem
  | Path.Path
  | SecureRandom.SecureRandom
  | ChildProcessSpawner.ChildProcessSpawner
  | Git
  | AttemptJournalStore
> {
  if (O.isSome(request.expectedHead)) {
    const head = yield* resolveGitCommit(
      request.targetPath,
      "HEAD",
      worktreeGitErrorAdapter(`Failed to resolve HEAD for ${request.targetPath}.`)
    );
    yield* assertAuthorizedHead(request, Str.trim(head));
  }
  const changes = yield* inspectRemovalChanges(
    request.targetPath,
    worktreeGitErrorAdapter(`Failed to inspect ${request.targetPath}.`)
  );
  return yield* A.match(changes, {
    onEmpty: () =>
      locateAttemptJournals(request.targetPath).pipe(
        Effect.flatMap((location) => exportAttemptJournals(request.targetPath, location)),
        Effect.flatMap((attemptJournals) =>
          removeWorktree(request, false).pipe(
            Effect.as(
              makeRemovalReceipt(
                request,
                WorktreeResidueReason.Enum.clean,
                O.none(),
                false,
                O.none(),
                A.empty(),
                A.empty(),
                attemptJournals
              )
            )
          )
        )
      ),
    onNonEmpty: (dirtyChanges) => WorktreeDirtyError.new(request.targetPath, A.length(dirtyChanges)),
  });
});

const MAX_REPORTED_HOLDERS = 8;

const DESKTOP_TERMINAL_SHELL_HINT =
  " A Claude Desktop Terminal panel shell is the shell behind a Code session's Terminal tab: the app starts it in the session folder even when the tab was never opened, and starts a new one there when it exits, so closing the tab does not free the checkout. Let its command finish (or stop it), run `cd ~` in that Terminal tab, then rerun.";

// `comm` is the kernel's short executable name: enough to tell an operator
// which holder (a `zsh` terminal panel, a `node` editor helper) to close. A
// Claude Desktop Terminal panel shell is named as such, because the operator
// may never have opened that tab. `note` says what the fence knows about the
// holder beyond its link family.
const describeHolder = Effect.fnUntraced(function* (
  holder: ProcessAttachment,
  note: string
): Effect.fn.Return<{ readonly text: string; readonly desktopTerminal: boolean }, never, FileSystem.FileSystem> {
  const name = yield* processName(holder.pid);
  const named = O.match(name, { onNone: () => "", onSome: (comm) => ` (${comm})` });
  const terminal = yield* desktopTerminalShellState(holder.pid);
  const role = O.match(terminal, {
    onNone: () => "",
    onSome: (state) =>
      DesktopTerminalShellState.match(state, {
        idle: () => " (the Claude Desktop Terminal panel shell)",
        busy: () => " (the Claude Desktop Terminal panel shell, running a command)",
      }),
  });
  return { text: `pid ${holder.pid}${named} via ${holder.kind}${role}${note}`, desktopTerminal: O.isSome(terminal) };
});

const describeAttachedProcesses = Effect.fnUntraced(function* (
  attachments: A.NonEmptyReadonlyArray<ProcessAttachment>,
  note = ""
): Effect.fn.Return<{ readonly listed: string; readonly hint: string }, never, FileSystem.FileSystem> {
  const holders = A.dedupeWith(attachments, (left, right) => left.pid === right.pid);
  const shown = A.take(holders, MAX_REPORTED_HOLDERS);
  const described = yield* Effect.forEach(shown, (holder) => describeHolder(holder, note), { concurrency: 1 });
  const listed = A.join(
    A.map(described, (holder) => holder.text),
    ", "
  );
  const hidden = A.length(holders) - A.length(shown);
  return {
    listed: hidden > 0 ? `${listed} and ${hidden} more` : listed,
    hint: A.some(described, (holder) => holder.desktopTerminal) ? DESKTOP_TERMINAL_SHELL_HINT : "",
  };
});

// The party asking for the retirement is the invoker's own chain (CLI, shell,
// agent session) and, when the request carries a session marker, everything
// that session spawned: a holder whose ancestry reaches the session pid is one
// of its helpers, not a writer the archive could lose. The marker is proven
// against /proc first (the entry immediately before the named session in the
// nearest-first chain, toward index 0 and the invoker, must carry it), so init,
// the desktop host, or a pid copied from elsewhere can
// never widen the fence.
const holdersOutsideInvoker = Effect.fnUntraced(function* (
  request: WorktreeRemovalRequest,
  attachments: ReadonlyArray<ProcessAttachment>
): Effect.fn.Return<ReadonlyArray<ProcessAttachment>, never, FileSystem.FileSystem> {
  if (request.exemptInvoker === undefined) {
    const foreign = yield* foreignHolderPids(request, attachments);
    return A.filter(attachments, (attachment) => HashSet.has(foreign, attachment.pid));
  }
  const chain = yield* invokerAncestryPids();
  const session = yield* O.match(request.exemptInvoker.sessionMarker, {
    onNone: () => Effect.succeed(O.none<number>()),
    onSome: (marker) => sessionRootOf(process.pid, marker),
  });
  const isExempt = (holder: ProcessAttachment): Effect.Effect<boolean, never, FileSystem.FileSystem> =>
    HashSet.has(chain, holder.pid)
      ? Effect.succeed(true)
      : O.match(session, {
          onNone: () => Effect.succeed(false),
          onSome: (pid) => Effect.map(ancestryPidsOf(holder.pid), HashSet.has(pid)),
        });
  return yield* Effect.filter(attachments, (holder) => Effect.map(isExempt(holder), Bool.not));
});

// The invoking session (its root process and everything running under it: the
// CLI, its shell, the agent session, that session's MCP servers and tool
// pipelines) is the party asking for the retirement, so a request that says so
// exempts holders under a recognized session command. Without that proof,
// only the invoking ancestry is exempt; terminal/worker siblings still block.
const pidsOutsideInvokerSession = Effect.fnUntraced(function* (
  pids: ReadonlyArray<number>
): Effect.fn.Return<HashSet.HashSet<number>, never, FileSystem.FileSystem> {
  const root = yield* invokerSessionRoot();
  if (root.rule === "chain-top") {
    const table = yield* ProcessTable;
    const processLineage2 = yield* processLineage(table.self);
    const chain = A.takeWhile(processLineage2, (status) => status.pid !== root.pid);
    const ancestry = HashSet.fromIterable(
      A.prepend(
        A.map(chain, (status) => status.pid),
        root.pid
      )
    );
    return HashSet.fromIterable(A.filter(pids, (pid) => !HashSet.has(ancestry, pid)));
  }
  const outside = yield* Effect.filter(pids, (pid) => Effect.map(descendsFromProcess(pid, root.pid), Bool.not));
  return HashSet.fromIterable(outside);
});

const foreignHolderPids = (
  request: WorktreeRemovalRequest,
  attachments: ReadonlyArray<ProcessAttachment>
): Effect.Effect<HashSet.HashSet<number>, never, FileSystem.FileSystem> => {
  const pids = A.dedupe(A.map(attachments, (attachment) => attachment.pid));
  return Bool.match(request.exemptInvokerSession === true, {
    onFalse: () => Effect.succeed(HashSet.fromIterable(pids)),
    onTrue: () => pidsOutsideInvokerSession(pids),
  });
};

// pid -> context-switch count of each idle desktop Terminal panel shell a fence
// scan set aside.
type QuietShells = HashMap.HashMap<number, number>;

type FenceHolders = {
  readonly blocking: ReadonlyArray<ProcessAttachment>;
  readonly quietShells: QuietShells;
};

// A process is an idle Claude Desktop Terminal panel shell standing in the
// checkout only by cwd: any open descriptor inside it keeps the process a holder.
const isIdleTerminalShell = (
  attachments: ReadonlyArray<ProcessAttachment>,
  pid: number
): Effect.Effect<boolean, never, FileSystem.FileSystem> =>
  A.every(
    A.filter(attachments, (attachment) => attachment.pid === pid),
    (attachment) => ProcessAttachmentKind.is.cwd(attachment.kind)
  )
    ? Effect.map(desktopTerminalShellState(pid), O.exists(DesktopTerminalShellState.is.idle))
    : Effect.succeed(false);

// Idle at two scans is not quiet between them: a builtin redirect such as
// `echo x >> notes` runs inside the shell with no child and no foreground-group
// change. A shell at its prompt is blocked in a read and makes no context
// switch until something wakes it, so the first scan records the count and a
// later scan sets the shell aside again only at the same count. A shell whose
// count cannot be read is never set aside.
const quietShellCount = Effect.fnUntraced(function* (
  attachments: ReadonlyArray<ProcessAttachment>,
  pid: number,
  earlier: O.Option<QuietShells>
): Effect.fn.Return<O.Option<number>, never, FileSystem.FileSystem> {
  if (!(yield* isIdleTerminalShell(attachments, pid))) {
    return O.none();
  }
  const table = yield* ProcessTable;
  const status3 = yield* table.status(pid);
  const count = O.flatMap(status3, (status) => status.contextSwitches);
  return O.filter(count, (now) =>
    O.match(earlier, {
      onNone: () => true,
      onSome: (scan) => O.exists(HashMap.get(scan, pid), (then) => then === now),
    })
  );
});

const isSelfRetirement = (request: WorktreeRemovalRequest): boolean =>
  O.exists(O.fromUndefinedOr(request.exemptInvoker), (exemption) => exemption.selfRetirement);

// The desktop app starts a Terminal-panel login shell in each Code session's
// folder whether or not the panel is ever opened, and starts a new one there
// when it exits, so a session retiring its own lane always finds one standing
// in it that the operator cannot see. At its prompt it writes nothing, so a
// self-retirement (the invoker started inside the lane it retires) leaves an
// idle one in place and removes the lane under it; its cwd becomes a deleted
// directory until the operator runs `cd`. One running a command, one that woke
// between scans, an editor, or another session still refuses. Any other
// request, including a `--lane` retirement of some other session's lane, keeps
// every holder blocking.
const setAsideIdleTerminalShells = Effect.fnUntraced(function* (
  request: WorktreeRemovalRequest,
  holders: ReadonlyArray<ProcessAttachment>,
  earlier: O.Option<QuietShells>
): Effect.fn.Return<FenceHolders, never, FileSystem.FileSystem> {
  if (!isSelfRetirement(request)) {
    return { blocking: holders, quietShells: HashMap.empty() };
  }
  const pids = A.dedupe(A.map(holders, (holder) => holder.pid));
  const counted = yield* Effect.forEach(
    pids,
    (pid) =>
      Effect.map(
        quietShellCount(holders, pid, earlier),
        O.map((count) => [pid, count] as const)
      ),
    { concurrency: 1 }
  );
  const quiet = HashMap.fromIterable(A.getSomes(counted));
  return {
    blocking: A.filter(holders, (holder) => !HashMap.has(quiet, holder.pid)),
    quietShells: quiet,
  };
});

// An inotify watch is a subscription to events, not a handle: nothing can be
// written through it, so a holder whose only hold on the fenced copy is a
// watch on its root (an editor's file watcher, such as WebStorm's
// fsnotifier) is `watching`, named in the receipt rather than refused. The
// fence's own rename makes such a watcher walk the moved tree again, opening
// each directory in turn to add its watch. A directory descriptor is a handle
// (`openat` creates through it), so that walk is waited out, never exempted:
// a watcher whose other holds are all directory descriptors is `walking`, and
// any other hold (a cwd, an open file) leaves a process `holding`.
const FenceHolderStanding = LiteralKit(["watching", "walking", "holding"]).pipe(
  $I.annoteSchema("FenceHolderStanding", {
    description:
      "How the archive fence treats one holder: an inotify watcher it names, a watcher it waits out while it walks the tree, or a holder that refuses.",
  })
);

type FenceHolderStanding = typeof FenceHolderStanding.Type;

type FenceStandings = { readonly [Standing in FenceHolderStanding]: ReadonlyArray<ProcessAttachment> };

const isDirectoryTarget = Effect.fnUntraced(function* (
  target: string
): Effect.fn.Return<boolean, never, FileSystem.FileSystem> {
  const fs = yield* FileSystem.FileSystem;
  const info = yield* fs.stat(target).pipe(Effect.option);
  return O.exists(info, (stat) => stat.type === "Directory");
});

// The standing of one process, from every attachment the scan found for it.
const holderStanding = Effect.fnUntraced(function* (
  attachments: ReadonlyArray<ProcessAttachment>
): Effect.fn.Return<FenceHolderStanding, never, FileSystem.FileSystem> {
  const handles = A.filter(attachments, (attachment) => !ProcessAttachmentKind.is.watch(attachment.kind));
  if (A.length(handles) === A.length(attachments)) {
    return FenceHolderStanding.Enum.holding;
  }
  if (A.isReadonlyArrayEmpty(handles)) {
    return FenceHolderStanding.Enum.watching;
  }
  if (!A.every(handles, (handle) => ProcessAttachmentKind.is.descriptor(handle.kind))) {
    return FenceHolderStanding.Enum.holding;
  }
  const directories = yield* Effect.forEach(handles, (handle) => isDirectoryTarget(handle.target), { concurrency: 1 });
  return Bool.every(directories) ? FenceHolderStanding.Enum.walking : FenceHolderStanding.Enum.holding;
});

type RankedHolder = {
  readonly standing: FenceHolderStanding;
  readonly group: ReadonlyArray<ProcessAttachment>;
};

const sortHolders = Effect.fnUntraced(function* (
  holders: ReadonlyArray<ProcessAttachment>
): Effect.fn.Return<FenceStandings, never, FileSystem.FileSystem> {
  const groups = R.values(A.groupBy(holders, (holder) => String(holder.pid)));
  const ranked = yield* Effect.forEach(
    groups,
    (group): Effect.Effect<RankedHolder, never, FileSystem.FileSystem> =>
      Effect.map(holderStanding(group), (standing) => ({ standing, group })),
    { concurrency: 1 }
  );
  const holdersIn = (standing: FenceHolderStanding): ReadonlyArray<ProcessAttachment> =>
    A.flatMap(
      A.filter(ranked, (entry) => entry.standing === standing),
      (entry: RankedHolder) => entry.group
    );
  return { watching: holdersIn("watching"), walking: holdersIn("walking"), holding: holdersIn("holding") };
});

type FenceScan = {
  readonly quietShells: QuietShells;
  readonly watchers: ReadonlyArray<ProcessAttachment>;
  readonly walking: ReadonlyArray<ProcessAttachment>;
};

type FenceQuiescence = {
  readonly quietShells: QuietShells;
  readonly watchers: ReadonlyArray<ProcessAttachment>;
};

const WALKING_WATCHER_NOTE = " (an inotify watcher still walking the tree)";

const WALKING_WATCHER_HINT =
  " An editor's file watcher (WebStorm's fsnotifier, for one) walks a watched tree again after the fence renames it; rerun once the editor settles, or exclude `.claude/worktrees` from the editor's project so it never watches lanes.";

/**
 * How long the archive fence waits out an inotify watcher re-walking the fenced tree.
 *
 * **Details**
 *
 * The default scans every 250 milliseconds, 40 scans in all (about ten
 * seconds), which outlasts an editor's walk of a full lane. A test provides
 * a shorter policy through `Effect.provideService(WorktreeFenceSettle, policy)`.
 *
 * **Example** (Read the default policy)
 *
 * ```ts
 * import { WorktreeFenceSettle } from "@beep/repo-cli/commands/Worktree"
 *
 * console.log(typeof WorktreeFenceSettle.key) // "string"
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export const WorktreeFenceSettle: Context.Reference<WorktreeFenceSettlePolicy> = Context.Reference(
  $I`WorktreeFenceSettle`,
  { defaultValue: () => WorktreeFenceSettlePolicy.make({ interval: Duration.millis(250), attempts: 40 }) }
);

const scanFence = Effect.fnUntraced(function* (
  request: WorktreeRemovalRequest,
  fencedPath: string,
  earlier: O.Option<QuietShells>
): Effect.fn.Return<FenceScan, WorktreeCommandError, FileSystem.FileSystem> {
  const scan = yield* scanProcessAttachments({ directory: fencedPath, kinds: ProcessAttachmentKind.literals });
  if (O.isNone(scan)) {
    return yield* WorktreeCommandError.make({
      message: `Refusing to retire ${request.targetPath}: the processes attached to it could not be enumerated, so the archive cannot be proven complete.`,
    });
  }
  // A shell can write after capture and then leave the fenced directory (or
  // exit) before this scan. It is no longer an attachment, but its earlier
  // exemption still needs to be revalidated before the copy is removed.
  if (O.isSome(earlier)) {
    const table = yield* ProcessTable;
    for (const [pid, before] of HashMap.toEntries(earlier.value)) {
      const status4 = yield* table.status(pid);
      const now = O.flatMap(status4, (status) => status.contextSwitches);
      if (!O.exists(now, (count) => count === before)) {
        return yield* WorktreeCommandError.make({
          message: `Refusing to retire ${request.targetPath}: an initially exempted desktop Terminal shell changed or departed during capture, so the archive cannot be proven complete.`,
        });
      }
    }
  }
  const holdersOutsideInvoker5 = yield* holdersOutsideInvoker(request, scan.value);
  const holders = yield* setAsideIdleTerminalShells(request, holdersOutsideInvoker5, earlier);
  const standings = yield* sortHolders(holders.blocking);
  if (A.isReadonlyArrayNonEmpty(standings.holding)) {
    const described = yield* describeAttachedProcesses(standings.holding);
    return yield* WorktreeCommandError.make({
      message: `Refusing to retire ${request.targetPath}: ${described.listed} still hold it, and any write they make after the archive is captured would be deleted with the fenced copy.${described.hint}`,
    });
  }
  return { quietShells: holders.quietShells, watchers: standings.watching, walking: standings.walking };
});

const settleFence = Effect.fnUntraced(function* (
  request: WorktreeRemovalRequest,
  fencedPath: string,
  earlier: O.Option<QuietShells>,
  policy: WorktreeFenceSettlePolicy,
  remaining: number
): Effect.fn.Return<FenceScan, WorktreeCommandError, FileSystem.FileSystem> {
  const scan = yield* scanFence(request, fencedPath, earlier);
  if (A.isReadonlyArrayEmpty(scan.walking) || remaining <= 1) {
    return scan;
  }
  yield* Effect.sleep(policy.interval);
  return yield* settleFence(request, fencedPath, earlier, policy, remaining - 1);
});

const assertQuiescentFence = Effect.fnUntraced(function* (
  request: WorktreeRemovalRequest,
  fencedPath: string,
  earlier: O.Option<QuietShells>
): Effect.fn.Return<FenceQuiescence, WorktreeCommandError, FileSystem.FileSystem> {
  const policy = yield* WorktreeFenceSettle;
  // Once capture has finished, any observed walker may have written uncaptured
  // bytes. Preserve that observation instead of waiting for its handles to close.
  const scan = yield* O.isSome(earlier)
    ? scanFence(request, fencedPath, earlier)
    : settleFence(request, fencedPath, earlier, policy, policy.attempts);
  if (A.isReadonlyArrayNonEmpty(scan.walking)) {
    const described = yield* describeAttachedProcesses(scan.walking, WALKING_WATCHER_NOTE);
    return yield* WorktreeCommandError.make({
      message: `Refusing to retire ${request.targetPath}: ${described.listed} still hold it after ${policy.attempts} scans ${Duration.format(policy.interval)} apart, and any write they make after the archive is captured would be deleted with the fenced copy.${WALKING_WATCHER_HINT}`,
    });
  }
  return { quietShells: scan.quietShells, watchers: scan.watchers };
});

const nameInotifyWatchers = (
  watchers: ReadonlyArray<ProcessAttachment>
): Effect.Effect<ReadonlyArray<WorktreeInotifyWatcher>, never, FileSystem.FileSystem> =>
  Effect.forEach(
    A.dedupeWith(watchers, (left, right) => left.pid === right.pid),
    (watcher) =>
      Effect.map(processName(watcher.pid), (command) => WorktreeInotifyWatcher.make({ pid: watcher.pid, command })),
    { concurrency: 1 }
  );

const fencedArchivePlan = Effect.fn("WorktreeRemovalService.fencedArchivePlan")(function* (
  request: WorktreeRemovalRequest,
  fenced: WorktreeRemovalRequest,
  journalStore: AttemptJournalStoreLocation,
  adminDir: string
): Effect.fn.Return<
  ArchiveRemovalPlan & {
    readonly head: GitObjectId;
    readonly quietShells: QuietShells;
    readonly attemptJournals: O.Option<AttemptJournalExport>;
  },
  WorktreeCommandError | WorktreePreservationError,
  WorktreeRemovalServiceRequirements
> {
  // The fence froze the writer set: nothing reaches the retiring tree by path any
  // more, so the processes attached to it now — by cwd or an open descriptor — are
  // exactly the ones able to write after the residue below is captured. The archive
  // is complete only if that set is empty, so any holder refuses the retirement (the
  // caller renames the checkout back) instead of racing its writes to the deletion.
  // The one exception is an idle desktop Terminal panel shell on a self-retirement:
  // at its prompt it writes nothing (see `setAsideIdleTerminalShells`), and the
  // rescan after capture holds it to the context-switch count recorded here.
  // An inotify watcher holds no handle at all, so it never blocks; its walk of
  // the renamed tree, which does open directories, is waited out (`settleFence`).
  const { quietShells } = yield* assertQuiescentFence(request, fenced.targetPath, O.none());
  yield* assertRegistrationSurvivedFence(request, adminDir);
  const changes = yield* inspectRemovalChanges(
    fenced.targetPath,
    preservationErrorAdapter("inspect-residue", `Failed to inspect ${fenced.targetPath}.`, fenced.targetPath)
  );
  const head = yield* inspectArchiveHead(fenced);
  // Authority is re-tied to the state actually being archived: the fenced HEAD must
  // still be the object id the caller's decision was made under.
  yield* assertAuthorizedHead(request, head);
  // Filed, at the location validated before the fence, before the capture moves any
  // material: a failed export leaves the fenced copy exactly as it was fenced, so the
  // caller's restore puts the lane back whole.
  const attemptJournals = yield* exportAttemptJournals(fenced.targetPath, journalStore);
  const plan = yield* planArchiveRemoval(fenced, head, A.isReadonlyArrayNonEmpty(changes));
  return { ...plan, head, quietShells, attemptJournals };
});

// A writer that reopens the lane by path, such as a detached job appending its log
// under `.beep/`, can recreate the original path while the fence holds the checkout
// aside. A plain rename back onto that path then fails and strands the checkout at
// its fenced name (#2130). The late writes are moved aside and named instead, so the
// checkout and its git link are back where they were and a rerun can finish.
const restoreFencedCheckout = Effect.fn("WorktreeRemovalService.restoreFencedCheckout")(function* (
  targetPath: string,
  retirePath: string,
  stamp: number
): Effect.fn.Return<O.Option<string>, WorktreeCommandError, FileSystem.FileSystem> {
  const fs = yield* FileSystem.FileSystem;
  const stranded = () =>
    WorktreeCommandError.make({
      message: `Retirement of ${targetPath} failed AND the checkout could not be restored; it remains intact at ${retirePath}.`,
    });
  const direct = yield* Effect.result(fs.rename(retirePath, targetPath));
  if (Result.isSuccess(direct)) return O.none<string>();
  const lateWritesPath = `${targetPath}.late-writes-${stamp}`;
  yield* fs.rename(targetPath, lateWritesPath).pipe(Effect.mapError(stranded));
  yield* fs.rename(retirePath, targetPath).pipe(Effect.mapError(stranded));
  return O.some(lateWritesPath);
});

const removeArchivedWorktree = Effect.fn("WorktreeRemovalService.removeArchivedWorktree")(function* (
  request: WorktreeRemovalRequest
): Effect.fn.Return<
  WorktreeRemovalReceipt,
  WorktreeCommandError | WorktreePreservationError,
  WorktreeRemovalServiceRequirements
> {
  const fs = yield* FileSystem.FileSystem;
  yield* assertNoDirtySubmodules(request);
  const preFenceHead = yield* inspectArchiveHead(request);
  // Fail fast before mutating anything when the checkout already advanced past the
  // caller's authority; the binding check runs again inside the fence below.
  yield* assertAuthorizedHead(request, preFenceHead);
  // Validate the residue root against the ORIGINAL path before fencing: the fenced
  // copy carries a different name, so the containment refusal below would no longer
  // recognize a root configured inside the retiring worktree.
  yield* residueBaseRoot(request.targetPath);
  // The attempt-journal store is located against the ORIGINAL path for the same reason.
  const journalStore = yield* locateAttemptJournals(request.targetPath);
  // ATOMIC FENCE: rename the checkout aside before capturing anything. After this
  // instant no new file can appear under the original path, while writers holding the
  // directory as cwd or via open descriptors follow the inode into the fenced copy.
  // The fenced copy is captured only once no such holder remains (below), and its
  // quiescence is re-verified after capture before the destructive removal.
  const now6 = yield* DateTime.now;
  const stamp = DateTime.toEpochMillis(now6);
  const retirePath = `${request.targetPath}.retiring-${stamp}`;
  const existingLock = yield* validateRemovalRequest(request);
  yield* refuseConcurrentFence(request, existingLock);
  const git = yield* Git;
  const adminDir = yield* git
    .gitDir(request.targetPath)
    .pipe(
      Effect.mapError(
        adaptGitKitError(
          GitCommand.gitDir(),
          worktreeGitErrorAdapter(`Could not resolve the git registration of ${request.targetPath}.`)
        )
      )
    );
  const ownedLock = O.match(existingLock, {
    onNone: () => O.some(`${FENCE_LOCK_REASON_PREFIX}${retirePath}`),
    onSome: () => O.none<string>(),
  });
  yield* O.match(ownedLock, {
    onNone: () => Effect.void,
    onSome: (reason) => lockFencedWorktree(request, reason),
  });
  yield* fs.rename(request.targetPath, retirePath).pipe(
    Effect.mapError((cause) =>
      WorktreeCommandError.make({ message: `Failed to fence ${request.targetPath} for retirement: ${cause.message}` })
    ),
    Effect.tapError(() =>
      fs.exists(request.targetPath).pipe(
        Effect.flatMap((inPlace) =>
          releaseOwnedFenceLock(
            request,
            O.filter(ownedLock, () => inPlace)
          )
        ),
        Effect.ignore
      )
    )
  );
  const fenced = WorktreeRemovalRequest.make({ ...request, targetPath: retirePath });
  const planned = yield* Effect.exit(fencedArchivePlan(request, fenced, journalStore, adminDir));
  if (Exit.isFailure(planned)) {
    // A refusal inside the fence restores the checkout exactly where it was; a failed
    // restore must name the fenced path loudly so nothing is presumed lost.
    const lateWrites = yield* restoreFencedCheckout(request.targetPath, retirePath, stamp);
    const released = yield* Effect.exit(releaseOwnedFenceLock(request, ownedLock));
    const refusal = Exit.isFailure(released) ? Cause.combine(planned.cause, released.cause) : planned.cause;
    return yield* O.match(lateWrites, {
      onNone: () => Effect.failCause(refusal),
      onSome: (lateWritesPath) =>
        Effect.fail(
          WorktreeCommandError.make({
            message: `${A.join(
              A.map(Cause.prettyErrors(refusal), (error) => error.message),
              "; "
            )} The checkout is restored at ${request.targetPath}; files written to that path while it was fenced are preserved at ${lateWritesPath}.`,
            path: request.targetPath,
            cause: refusal,
          })
        ),
    });
  }
  const { reason, manifest, head, unpushedInspection, quietShells, attemptJournals } = planned.value;
  // Re-verify quiescence after capture and before the destructive remove. A scan is a
  // one-time observation, so a same-uid process could have attached to the fenced copy
  // during the capture phase (git status, patch, file copy) — the longest part of the
  // window. If one did, its later writes are not in the archive, so the fenced copy is
  // PRESERVED (named) instead of deleted, turning a would-be silent loss into a
  // recoverable directory. Only the tiny gap between this scan and the remove itself
  // stays open, which no one-time check on a POSIX tree can close.
  const reQuiescent = yield* Effect.result(assertQuiescentFence(request, retirePath, O.some(quietShells)));
  if (Result.isFailure(reQuiescent)) {
    yield* releaseOwnedFenceLock(request, ownedLock);
    yield* pruneWorktreeMetadata(request.mainCheckout);
    return yield* WorktreeCommandError.make({
      message: `Archived ${request.targetPath}, but a process attached to it, or a desktop Terminal panel shell standing in it became active, during capture; the fenced copy is preserved at ${retirePath} rather than deleted so no late write is lost.`,
    });
  }
  yield* fs.remove(retirePath, { recursive: true }).pipe(
    Effect.mapError(() =>
      WorktreeCommandError.make({
        message: `Archived ${request.targetPath} but could not delete the fenced copy; it remains at ${retirePath}.`,
      })
    )
  );
  yield* liftRegisteredLock(request);
  yield* pruneWorktreeMetadata(request.mainCheckout);
  // New commits can never be orphaned by any of the above: directory removal leaves
  // the shared object store intact, and the branch ref falls only to this
  // compare-and-swap on the archived head.
  const branchDeleted = yield* deleteArchivedBranch(request, head);
  const argument1 = O.some(unpushedInspection);
  const argument2 = A.sort(reQuiescent.success.quietShells.pipe(HashMap.keys, A.fromIterable), N.Order);
  const nameInotifyWatchers1 = yield* nameInotifyWatchers(reQuiescent.success.watchers);
  return makeRemovalReceipt(
    request,
    reason,
    manifest,
    branchDeleted,
    argument1,
    argument2,
    nameInotifyWatchers1,
    attemptJournals
  );
});

const removeImpl = Effect.fn("WorktreeRemovalService.remove")(function* (
  request: WorktreeRemovalRequest
): Effect.fn.Return<
  WorktreeRemovalReceipt,
  WorktreeCommandError | WorktreeDirtyError | WorktreePreservationError,
  WorktreeRemovalServiceRequirements
> {
  yield* validateRemovalRequest(request);
  return yield* Bool.match(request.archive, {
    onFalse: () => removeLegacyWorktree(request),
    onTrue: () => removeArchivedWorktree(request),
  });
});

const makeWorktreeRemovalService = Effect.fn("WorktreeRemovalService.make")(function* () {
  const runtimeContext = yield* Effect.context<WorktreeRemovalServiceRequirements>();
  return WorktreeRemovalService.of({
    remove: Effect.fn("WorktreeRemovalService.remove")((request) =>
      removeImpl(request).pipe(Effect.provide(runtimeContext))
    ),
    hasUnpushedCommits: Effect.fn("WorktreeRemovalService.hasUnpushedCommits")((targetPath, branch) =>
      inspectUnpushedAsCommandError(targetPath, branch).pipe(
        Effect.map((inspection) => inspection.unpushed),
        Effect.provide(runtimeContext)
      )
    ),
  });
});

// Git runs merge drivers at the checkout root, so the root `beep` script resolves in every lane.
// `--silent` keeps Bun's script echo off stderr, leaving only the driver's own diagnostic.
const REGENERATE_MERGE_DRIVER = "bun run --silent beep git merge-driver regenerate %O %A %B %P";
const REGENERATE_MERGE_DRIVER_SOURCE = "packages/tooling/tool/cli/src/commands/Git/Git.command.ts";

/**
 * Installs the fail-closed projection driver in this clone's local Git config.
 *
 * **Details**
 * The driver runs the checkout's own `beep git merge-driver regenerate`, so
 * retiring a lane cannot strand the common config on an absolute path into
 * that lane. A checkout without that command source refuses the install.
 *
 * **Example** (Prepare local Git configuration)
 * ```ts
 * import { installRegenerateMergeDriver } from "@beep/repo-cli/commands/Worktree"
 * import * as Effect from "effect/Effect"
 * Effect.isEffect(installRegenerateMergeDriver("/checkout")) // => true
 * ```
 *
 * @category commands
 * @since 0.0.0
 */
export const installRegenerateMergeDriver = Effect.fn("Worktree.installRegenerateMergeDriver")(
  function* (checkout: string) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    if (!(yield* fs.exists(path.join(checkout, REGENERATE_MERGE_DRIVER_SOURCE)))) {
      return yield* WorktreeCommandError.make({
        message: "Projection merge-driver adapter is missing.",
        cause: undefined,
      });
    }
    const git = yield* Git;
    // A plain `git config <key> <value>` writes the repository's local config, as `--local` did.
    for (const [key, value] of R.toEntries({
      name: "Regenerate pure repository projections",
      driver: REGENERATE_MERGE_DRIVER,
      recursive: "binary",
    })) {
      yield* git
        .configSet(checkout, `merge.regenerate.${key}`, value)
        .pipe(
          Effect.mapError(
            adaptGitKitError(
              GitCommand.configSet(`merge.regenerate.${key}`, value),
              worktreeGitErrorAdapter("Cannot install projection merge driver.")
            )
          )
        );
    }
  },
  Effect.mapError(WorktreeCommandError.new("Cannot install projection merge driver."))
);

/**
 * Removal layer that still requires a {@link WorktreeMergedPullRequestProbe} and an attempt-journal store.
 *
 * **When to use**
 *
 * Use when the merged-pull-request probe or the attempt-journal store must be
 * substituted, such as a test that asserts the verdict recorded for a pruned
 * upstream without reaching GitHub. Command wiring uses
 * {@link WorktreeRemovalServiceLive} instead.
 *
 * **Example** (Provide a stub probe and the attempt-journal store to the removal layer)
 *
 * ```ts
 * import { WorktreeMergedPullRequestProbe, WorktreeRemovalServiceLayer } from "@beep/repo-cli/commands/Worktree"
 * import { AttemptJournalStore } from "@beep/repo-cli/test/Yeet"
 * import * as Effect from "effect/Effect";
 * import * as Layer from "effect/Layer";
 * import * as O from "effect/Option"
 *
 * const probe = Layer.succeed(
 *   WorktreeMergedPullRequestProbe,
 *   WorktreeMergedPullRequestProbe.of({ mergedAtHead: () => Effect.succeed(O.none()) })
 * )
 * const removal = WorktreeRemovalServiceLayer.pipe(Layer.provide(Layer.mergeAll(probe, AttemptJournalStore.layer)))
 * console.log(Layer.isLayer(removal)) // true
 * ```
 *
 * @category layers
 * @since 0.0.0
 */
export const WorktreeRemovalServiceLayer: Layer.Layer<
  WorktreeRemovalService,
  never,
  WorktreeRemovalServiceRequirements
> = Layer.effect(WorktreeRemovalService, makeWorktreeRemovalService());

/**
 * Live layer for preservation-first worktree removal with the GitHub-backed probe and the filesystem attempt-journal store.
 *
 * **Example** (Reference the live removal layer)
 *
 * ```ts
 * import { WorktreeRemovalServiceLive } from "@beep/repo-cli/commands/Worktree"
 *
 * console.log(typeof WorktreeRemovalServiceLive) // "object"
 * ```
 *
 * @category layers
 * @since 0.0.0
 */
export const WorktreeRemovalServiceLive: Layer.Layer<
  WorktreeRemovalService,
  never,
  | Digest.Digest
  | SecureRandom.SecureRandom
  | FileSystem.FileSystem
  | Path.Path
  | ChildProcessSpawner.ChildProcessSpawner
  | Git
> = WorktreeRemovalServiceLayer.pipe(
  Layer.provide(Layer.mergeAll(WorktreeMergedPullRequestProbeLive, AttemptJournalStore.layer))
);
