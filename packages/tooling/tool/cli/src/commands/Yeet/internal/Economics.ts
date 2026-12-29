/**
 * Run-mode durations folded from live yeet attempt journals.
 *
 * **Details**
 *
 * {@link YeetEconomicsSource} reads `.beep/yeet/runs/<runId>/attempts.ndjson`
 * and orphan `verdict.json` files into normalized journals, for a fleet also
 * the workstation store of removed checkouts' journals. The pure fold
 * {@link buildYeetEconomicsReport} turns them into one row per run mode. Nothing
 * is written to disk.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import { $RepoCliId } from "@beep/identity/packages";
import { readContainedFileStringNoFollow } from "@beep/repo-cli-kit/cli/FsGuards";
import { JsonStringCodec } from "@beep/repo-cli-kit/schema/JsonCodec";
import { nearestRank } from "@beep/repo-cli-kit/stats/NearestRank";
import { findRepoRoot } from "@beep/repo-utils";
import { thunkFalse } from "@beep/utils";
import * as A from "effect/Array";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { constant, constFalse, constTrue, flow, pipe } from "effect/Function";
import * as HashMap from "effect/HashMap";
import * as HashSet from "effect/HashSet";
import * as Layer from "effect/Layer";
import * as Num from "effect/Number";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import * as R from "effect/Record";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { YeetAttemptTerminationReason } from "../../../internal/repo-run/AttemptTerminationJournal.ts";
import { repoRunArtifactId } from "../../../internal/repo-run/RepoRunArtifacts.ts";
import {
  readCloneFleetRepository,
  readCloneOriginUrl,
  readConfiguredFleetRoots,
} from "../../Worktree/internal/FleetRoots.ts";
import { CLAUDE_WORKTREES_RELATIVE_ROOT, WORKTREES_ROOT_SUFFIX } from "../../Worktree/Worktree.constants.ts";
import { canonicalRepositoryIdentity } from "./ArtifactPaths.ts";
import { attemptJournalStoreRunsDirectory, readCheckoutClone } from "./AttemptJournalStore.ts";
import {
  EconomicsAttempt,
  EconomicsAttemptClass,
  EconomicsJournal,
  EconomicsLane,
  EconomicsModeDurationRow,
  EconomicsScopeRequest,
  YeetEconomicsError,
  YeetEconomicsErrorReason,
  YeetEconomicsReport,
} from "./Economics.schemas.ts";
import { DEFAULT_YEET_PACKET_DIR, YeetRunMode } from "./Planner.schemas.ts";
import { YeetFailureKind, YeetLaneStatus, YeetOutcome } from "./Verdict.ts";
import type * as Digest from "effect/crypto/Digest";
import type { YeetEconomicsOptions } from "./Economics.schemas.ts";

const $I = $RepoCliId.create("commands/Yeet/internal/Economics");

const RUNS_DIRECTORY_NAME = "runs";
const JOURNAL_FILE_NAME = "attempts.ndjson";
const VERDICT_FILE_NAME = "verdict.json";
const CHECKOUT_PREFIX = "beep-effect";
const FLEET_READ_CONCURRENCY = 8;
const UNKNOWN_KEY = "unknown";
// The checkout label of the attempt-journal store's journals in a fleet read.
const RETAINED_CHECKOUT_LABEL = "(retained)";

// PERIL-11 slice 2: the monitor lanes that wait on hosted state, as verdicts
// record them: the checks watch (`Planner.ts`, `gh pr checks --watch`), and the
// readiness loop a publish runs attached when background monitoring is
// unavailable (`Handler.ts` relabels the submit step). The detached submit
// (labelled `monitor:until-ready:submit`) only launches the readiness job, and
// that job writes no attempt journal.
const CHECKS_WATCH_LANE_ID = "monitor:02-pr-checks-watch";
const ATTACHED_READY_MONITOR_LABEL = "monitor:until-ready:attached";

// Ruling 75: the termination reasons `reconcileJournalLocked` stamps with its
// own clock when it sweeps an unfinished start, so their `recordedAt` is the
// sweep, not the moment the attempt died.
const EconomicsReconcilerStampedReason = YeetAttemptTerminationReason.pick([
  "legacy-unowned-start",
  "owner-dead",
  "stale-unverifiable-owner",
]).pipe(
  $I.annoteSchema("EconomicsReconcilerStampedReason", {
    description:
      "Termination reasons written by the journal reconciler at sweep time rather than at the attempt's death.",
  })
);
const isReconcilerStampedReason = S.is(EconomicsReconcilerStampedReason);

const LenientString = S.OptionFromOptionalNullOr(S.String);

class EconomicsVerdictLaneRow extends S.Opaque<EconomicsVerdictLaneRow, { readonly brand: unique symbol }>()(
  S.Struct({
    id: S.String,
    label: S.String,
    status: YeetLaneStatus,
    durationMs: S.OptionFromOptionalNullOr(S.Finite),
  }).pipe(
    $I.annoteSchema("EconomicsVerdictLaneRow", {
      description: "The verdict-lane fields the economics fold consumes.",
    })
  )
) {}

class EconomicsVerdictRow extends S.Opaque<EconomicsVerdictRow, { readonly brand: unique symbol }>()(
  S.Struct({
    attemptId: LenientString,
    mode: LenientString,
    outcome: S.OptionFromOptionalNullOr(YeetOutcome),
    failureKind: S.OptionFromOptionalNullOr(YeetFailureKind),
    startedAt: LenientString,
    endedAt: LenientString,
    createdAt: LenientString,
    elapsedMs: S.OptionFromOptionalNullOr(S.Finite),
    lanes: S.Array(EconomicsVerdictLaneRow).pipe(
      S.withDecodingDefaultKey(Effect.succeed(A.empty<typeof EconomicsVerdictLaneRow.Encoded>()))
    ),
  }).pipe(
    $I.annoteSchema("EconomicsVerdictRow", {
      description: "The verdict fields the economics fold consumes, from a finished row or an orphan verdict file.",
    })
  )
) {}

const JournalSchemaVersion = S.tag("yeet-attempt-journal/v1");

class EconomicsStartedRow extends S.Opaque<EconomicsStartedRow, { readonly brand: unique symbol }>()(
  S.TaggedStruct("attempt-started", {
    schemaVersion: JournalSchemaVersion,

    attemptId: S.String,
    startedAt: LenientString,
    mode: LenientString,
  }).pipe(
    $I.annoteSchema("EconomicsStartedRow", { description: "The attempt-started fields the economics fold consumes." })
  )
) {}

class EconomicsFinishedRow extends S.Opaque<EconomicsFinishedRow, { readonly brand: unique symbol }>()(
  S.TaggedStruct("attempt-finished", {
    schemaVersion: JournalSchemaVersion,

    attemptId: S.String,
    recordedAt: LenientString,
    verdict: EconomicsVerdictRow,
  }).pipe(
    $I.annoteSchema("EconomicsFinishedRow", { description: "The attempt-finished fields the economics fold consumes." })
  )
) {}

class EconomicsTerminatedRow extends S.Opaque<EconomicsTerminatedRow, { readonly brand: unique symbol }>()(
  S.TaggedStruct("attempt-terminated", {
    schemaVersion: JournalSchemaVersion,

    attemptId: S.String,
    recordedAt: LenientString,
    reason: YeetAttemptTerminationReason,
  }).pipe(
    $I.annoteSchema("EconomicsTerminatedRow", {
      description: "The attempt-terminated fields the economics fold consumes.",
    })
  )
) {}

const EconomicsJournalRow = S.Union([EconomicsStartedRow, EconomicsFinishedRow, EconomicsTerminatedRow]).pipe(
  S.toTaggedUnion("_tag")
);

type EconomicsJournalRow = typeof EconomicsJournalRow.Type;

const EconomicsJournalRowJson = JsonStringCodec(EconomicsJournalRow);
const EconomicsVerdictRowJson = JsonStringCodec(EconomicsVerdictRow);

const parseMillis = (value: string): O.Option<number> => O.map(DateTime.make(value), DateTime.toEpochMillis);
const roundedRank = (values: ReadonlyArray<number>, quantile: number): O.Option<number> =>
  O.map(nearestRank(values, quantile), Num.round(0));

interface TerminalFacts {
  readonly reason: O.Option<YeetAttemptTerminationReason>;
  readonly recordedAt: O.Option<string>;
  readonly verdict: O.Option<EconomicsVerdictRow>;
}

interface JournalFold {
  readonly starts: HashMap.HashMap<string, EconomicsStartedRow>;
  readonly terminals: HashMap.HashMap<string, TerminalFacts>;
}

const emptyJournalFold: JournalFold = { starts: HashMap.empty(), terminals: HashMap.empty() };

const recordTerminal = (fold: JournalFold, attemptId: string, facts: TerminalFacts): JournalFold => ({
  ...fold,
  terminals: HashMap.set(fold.terminals, attemptId, facts),
});

const stepJournalFold = (fold: JournalFold, row: EconomicsJournalRow): JournalFold =>
  EconomicsJournalRow.match(row, {
    "attempt-started": (started): JournalFold => ({
      ...fold,
      starts: HashMap.set(fold.starts, started.attemptId, started),
    }),
    "attempt-finished": (finished) =>
      recordTerminal(fold, finished.attemptId, {
        verdict: O.some(finished.verdict),
        recordedAt: finished.recordedAt,
        reason: O.none(),
      }),
    "attempt-terminated": (terminated) =>
      recordTerminal(fold, terminated.attemptId, {
        verdict: O.none(),
        recordedAt: terminated.recordedAt,
        reason: O.some(terminated.reason),
      }),
  });

const decodeJournalText = (text: string): ReadonlyArray<EconomicsJournalRow> =>
  A.getSomes(A.map(Str.split(text, "\n"), (line) => EconomicsJournalRowJson.decodeOption(line)));

const economicsLane = (lane: EconomicsVerdictLaneRow): EconomicsLane =>
  EconomicsLane.make({ id: lane.id, label: lane.label, status: lane.status, durationMs: lane.durationMs });

const elapsedBetween = (startedAt: O.Option<string>, endedAt: O.Option<string>): O.Option<number> =>
  O.flatMap(O.flatMap(startedAt, parseMillis), (start) => O.map(O.flatMap(endedAt, parseMillis), (end) => end - start));

const attemptFromTerminal = (
  attemptId: string,
  terminal: TerminalFacts,
  start: O.Option<EconomicsStartedRow>
): EconomicsAttempt => {
  const fromVerdict = <A>(pick: (verdict: EconomicsVerdictRow) => O.Option<A>): O.Option<A> =>
    O.flatMap(terminal.verdict, pick);
  const fromStart = <A>(pick: (started: EconomicsStartedRow) => O.Option<A>): O.Option<A> => O.flatMap(start, pick);
  const startedAt = O.orElse(
    fromVerdict((verdict) => verdict.startedAt),
    () => fromStart((started) => started.startedAt)
  );
  const endedAt = pipe(
    fromVerdict((verdict) => verdict.endedAt),
    O.orElse(() => fromVerdict((verdict) => verdict.createdAt)),
    O.orElse(() => terminal.recordedAt)
  );
  const measuredEnd = O.filter(endedAt, () => !O.exists(terminal.reason, isReconcilerStampedReason));
  return EconomicsAttempt.make({
    attemptId,
    mode: O.orElse(
      fromVerdict((verdict) => verdict.mode),
      () => fromStart((started) => started.mode)
    ),
    outcome: fromVerdict((verdict) => verdict.outcome),
    failureKind: fromVerdict((verdict) => verdict.failureKind),
    elapsedMs: O.orElse(
      fromVerdict((verdict) => verdict.elapsedMs),
      () => elapsedBetween(startedAt, measuredEnd)
    ),
    terminationReason: terminal.reason,
    lanes: O.match(terminal.verdict, {
      onNone: A.empty<EconomicsLane>,
      onSome: (verdict) => A.map(verdict.lanes, economicsLane),
    }),
  });
};

const applyOrphanVerdict = (
  terminals: HashMap.HashMap<string, TerminalFacts>,
  verdictText: O.Option<string>,
  excluded: HashSet.HashSet<string>
): HashMap.HashMap<string, TerminalFacts> =>
  pipe(
    verdictText,
    O.flatMap(EconomicsVerdictRowJson.decodeOption),
    O.flatMap((verdict) => O.map(verdict.attemptId, (attemptId) => ({ attemptId, verdict }))),
    O.filter(({ attemptId }) => !HashMap.has(terminals, attemptId) && !HashSet.has(excluded, attemptId)),
    O.match({
      onNone: () => terminals,
      onSome: ({ attemptId, verdict }) =>
        HashMap.set(terminals, attemptId, {
          verdict: O.some(verdict),
          recordedAt: O.none(),
          reason: O.none(),
        }),
    })
  );

interface RunIdentity {
  readonly checkout: string;
  readonly runId: string;
}

// A folded journal and every attempt id its rows or orphan verdict named, so a
// fleet read can tell which retained attempts a live journal already holds.
interface FoldedJournal {
  readonly attemptIds: HashSet.HashSet<string>;
  readonly journal: EconomicsJournal;
}

const foldRunJournal = (
  run: RunIdentity,
  journalText: O.Option<string>,
  verdictText: O.Option<string>,
  excluded: HashSet.HashSet<string>
): FoldedJournal => {
  const rows = O.match(journalText, { onNone: A.empty<EconomicsJournalRow>, onSome: decodeJournalText });
  const { starts, terminals: recorded } = A.reduce(
    A.filter(rows, (row) => !HashSet.has(excluded, row.attemptId)),
    emptyJournalFold,
    stepJournalFold
  );
  const terminals = applyOrphanVerdict(recorded, verdictText, excluded);
  return {
    journal: EconomicsJournal.make({
      checkout: run.checkout,
      runId: run.runId,
      attempts: A.map(HashMap.toEntries(terminals), ([attemptId, terminal]) =>
        attemptFromTerminal(attemptId, terminal, HashMap.get(starts, attemptId))
      ),
    }),
    attemptIds: starts.pipe(
      HashMap.keys,
      HashSet.fromIterable,
      HashSet.union(terminals.pipe(HashMap.keys, HashSet.fromIterable))
    ),
  };
};

interface EconomicsCheckout {
  readonly label: string;
  readonly runsDirectory: string;
}

const checkoutOrder = Order.mapInput(Order.String, (checkout: EconomicsCheckout) => checkout.label);

// No-follow directory test: a symlink is never a directory here, so a
// symlinked checkout or run directory is skipped rather than read through.
const isRealDirectory = Effect.fnUntraced(function* (entry: string) {
  const fs = yield* FileSystem.FileSystem;
  const pipe1 = yield* fs.readLink(entry).pipe(Effect.option);
  if (O.isSome(pipe1)) {
    return false;
  }
  const pipe2 = yield* fs.stat(entry).pipe(Effect.option);
  return O.exists(pipe2, (info) => Str.Equivalence(info.type, "Directory"));
});

const listDirectory = Effect.fnUntraced(function* (directory: string) {
  const fs = yield* FileSystem.FileSystem;
  const entries = yield* fs.readDirectory(directory).pipe(Effect.orElseSucceed(A.empty<string>));
  return A.sort(entries, Order.String);
});

const realDirectoryNames = Effect.fnUntraced(function* (directory: string, keep: (name: string) => boolean) {
  const path = yield* Path.Path;
  const listDirectory3 = yield* listDirectory(directory);
  return yield* Effect.filter(A.filter(listDirectory3, keep), (name) => isRealDirectory(path.join(directory, name)));
});

// The projects root is the clone's parent (ruling 73). Only when `.git` is
// unreadable does the directory name decide: a lane under `<clone>-worktrees/`
// sits one level deeper than a clone.
const projectsRootOf = Effect.fnUntraced(function* (repoRoot: string) {
  const path = yield* Path.Path;
  const parent = path.dirname(repoRoot);
  const cloneRootOf5 = yield* readCheckoutClone(repoRoot);
  return O.getOrElse(
    O.map(cloneRootOf5, (clone) => path.dirname(clone)),
    () => (Str.endsWith(WORKTREES_ROOT_SUFFIX)(path.basename(parent)) ? path.dirname(parent) : parent)
  );
});

const hasRunsDirectory = Effect.fnUntraced(function* (runsDirectory: string) {
  const fs = yield* FileSystem.FileSystem;
  return yield* fs.exists(runsDirectory).pipe(Effect.orElseSucceed(thunkFalse));
});

// `--fleet` candidates (ruling 73): every `beep-effect*` directory under the
// projects root, every lane inside a `beep-effect*-worktrees` directory, and
// every lane under a clone's `.claude/worktrees`. Symlinks are never followed.
// With a configured fleet roots list each root contributes the same shapes,
// filtered by its own name prefix (none: every real directory).
const fleetCandidates = Effect.fnUntraced(function* (
  projectsRoot: string,
  keep: (name: string) => boolean = Str.startsWith(CHECKOUT_PREFIX)
) {
  const path = yield* Path.Path;
  const names = yield* realDirectoryNames(projectsRoot, keep);
  const nested = yield* Effect.forEach(
    names,
    (name) => {
      const directory = path.join(projectsRoot, name);
      const isWorktreesRoot = Str.endsWith(WORKTREES_ROOT_SUFFIX)(name);
      const lanesRoot = isWorktreesRoot ? directory : path.join(directory, CLAUDE_WORKTREES_RELATIVE_ROOT);
      const lanes = Effect.map(
        realDirectoryNames(lanesRoot, constTrue),
        A.map((lane) => path.join(lanesRoot, lane))
      );
      return isWorktreesRoot ? lanes : Effect.map(lanes, A.prepend(directory));
    },
    { concurrency: 1 }
  );
  return A.flatten(nested);
});

const fleetScopeCandidates = Effect.fnUntraced(function* (repoRoot: string, projectsRoot: string) {
  const clone = yield* readCheckoutClone(repoRoot);
  const repository = yield* readCloneFleetRepository(O.getOrElse(clone, () => repoRoot));
  const configured = yield* readConfiguredFleetRoots(repository).pipe(
    Effect.catchTag("WorktreeCommandError", (error) =>
      Effect.as(
        Effect.logWarning(`Fleet attempt journals: ${error.message} Using the derived projects root.`),
        O.none()
      )
    )
  );
  if (O.isNone(configured)) {
    return yield* fleetCandidates(projectsRoot);
  }
  const nested = yield* Effect.forEach(
    configured.value.roots,
    (root) => fleetCandidates(root.path, root.namePrefix === undefined ? constTrue : Str.startsWith(root.namePrefix)),
    { concurrency: 1 }
  );
  const ownOrigin = yield* readCloneFleetOrigin(O.getOrElse(clone, () => repoRoot));
  const sharesOrigin = Effect.fnUntraced(function* (candidate: string) {
    const candidateClone = yield* readCheckoutClone(candidate);
    const origin = yield* readCloneFleetOrigin(O.getOrElse(candidateClone, () => candidate));
    return O.isSome(ownOrigin) && O.contains(origin, ownOrigin.value);
  });
  return yield* Effect.filter(A.flatten(nested), sharesOrigin);
});

// PERIL-11 slice 2: a checkout reachable through two roots (a symlinked root
// such as an alias of a T3 worktree root, or a lane listed under two roots) is
// read once, under the first path that reached it. A path whose real path
// cannot be read is its own key.
const dedupeByRealPath = Effect.fnUntraced(function* (checkouts: ReadonlyArray<string>) {
  const fs = yield* FileSystem.FileSystem;
  const keyed = yield* Effect.forEach(
    checkouts,
    (checkout) =>
      Effect.map(fs.realPath(checkout).pipe(Effect.orElseSucceed(constant(checkout))), (real) => ({ checkout, real })),
    { concurrency: 1 }
  );
  return A.map(
    A.dedupeWith(keyed, (self, that) => Str.Equivalence(self.real, that.real)),
    (entry) => entry.checkout
  );
});

const resolveScopeRoots = Effect.fnUntraced(function* (repoRoot: string, projectsRoot: string, fleet: boolean) {
  if (!fleet) {
    return A.of(repoRoot);
  }
  const candidates = yield* fleetScopeCandidates(repoRoot, projectsRoot);
  return yield* dedupeByRealPath(A.prepend(candidates, repoRoot));
});

const resolveCheckouts = Effect.fnUntraced(function* (request: EconomicsScopeRequest) {
  const path = yield* Path.Path;
  const repoRoot = path.resolve(request.repoRoot);
  const projectsRoot = yield* projectsRootOf(repoRoot);
  const roots: ReadonlyArray<string> = yield* resolveScopeRoots(repoRoot, projectsRoot, request.fleet);
  const checkouts = A.map(
    roots,
    (root): EconomicsCheckout => ({
      label: path.relative(projectsRoot, root),
      runsDirectory: path.join(root, DEFAULT_YEET_PACKET_DIR, RUNS_DIRECTORY_NAME),
    })
  );
  const withRuns = yield* Effect.filter(checkouts, (checkout) => hasRunsDirectory(checkout.runsDirectory));
  if (!request.fleet && A.isReadonlyArrayEmpty(withRuns)) {
    return yield* YeetEconomicsError.make({
      reason: "no-runs-directory",
      message: `no ${DEFAULT_YEET_PACKET_DIR}/${RUNS_DIRECTORY_NAME} under ${repoRoot}`,
    });
  }
  return A.sort(withRuns, checkoutOrder);
});

const readRunFile = (
  runsDirectory: string,
  target: string
): Effect.Effect<O.Option<string>, never, FileSystem.FileSystem | Path.Path> =>
  readContainedFileStringNoFollow(runsDirectory, target).pipe(
    Effect.map((read) => read.contents),
    Effect.catchTag("FsGuardError", () => Effect.succeed(O.none<string>()))
  );

const readRunJournal = Effect.fnUntraced(function* (
  checkout: EconomicsCheckout,
  runId: string,
  excluded: HashSet.HashSet<string>
) {
  const path = yield* Path.Path;
  const runDirectory = path.join(checkout.runsDirectory, runId);
  const journalText = yield* readRunFile(checkout.runsDirectory, path.join(runDirectory, JOURNAL_FILE_NAME));
  const verdictText = yield* readRunFile(checkout.runsDirectory, path.join(runDirectory, VERDICT_FILE_NAME));
  return foldRunJournal({ checkout: checkout.label, runId }, journalText, verdictText, excluded);
});

const noExcludedAttempts: (runId: string) => HashSet.HashSet<string> = constant(HashSet.empty());
const orNoExcludedAttempts: (excluded: O.Option<HashSet.HashSet<string>>) => HashSet.HashSet<string> = O.getOrElse(
  HashSet.empty<string>
);

// Every real run directory, or only the branch's; a stray file or a symlink
// under `runs/` is skipped without a diagnostic.
const readCheckoutJournals = Effect.fnUntraced(function* (
  checkout: EconomicsCheckout,
  runId: O.Option<string>,
  excludedFor: (runId: string) => HashSet.HashSet<string> = noExcludedAttempts
) {
  const runIds = yield* realDirectoryNames(
    checkout.runsDirectory,
    (name) => O.isNone(runId) || O.contains(runId, name)
  );
  return yield* Effect.forEach(runIds, (id) => readRunJournal(checkout, id, excludedFor(id)), { concurrency: 1 });
});

// Every attempt id the live journals hold, by run: a retained copy of one of
// them is dropped before the fold, so live rows win.
const liveAttemptsByRun = (live: ReadonlyArray<FoldedJournal>): HashMap.HashMap<string, HashSet.HashSet<string>> =>
  A.reduce(live, HashMap.empty<string, HashSet.HashSet<string>>(), (byRun, folded) =>
    HashMap.set(
      byRun,
      folded.journal.runId,
      HashSet.union(folded.attemptIds, orNoExcludedAttempts(HashMap.get(byRun, folded.journal.runId)))
    )
  );

// The attempt-journal store's partition for the clone's repository, read as one
// more checkout labelled `(retained)` (PERIL-11). Retained rows of an attempt a
// live journal of the same run holds are dropped (`foldRunJournal`). A clone with
// no GitHub origin has no partition; an unresolvable state root warns, since a
// report never fails over its scope.
const readRetainedJournals = Effect.fnUntraced(function* (
  repoRoot: string,
  runId: O.Option<string>,
  live: ReadonlyArray<FoldedJournal>
) {
  const path = yield* Path.Path;
  const root = path.resolve(repoRoot);
  const clone = yield* readCheckoutClone(root);
  const repository = yield* readCloneFleetRepository(O.getOrElse(clone, () => root));
  const runsDirectory = yield* Effect.transposeOption(O.map(repository, attemptJournalStoreRunsDirectory)).pipe(
    Effect.catchTag("AttemptJournalStoreError", (error) =>
      Effect.as(
        Effect.logWarning(`Fleet attempt journals: ${error.message} Skipping the retained attempt journals.`),
        O.none<string>()
      )
    )
  );
  if (O.isNone(runsDirectory)) {
    return A.empty<FoldedJournal>();
  }
  const liveAttempts = liveAttemptsByRun(live);
  return yield* readCheckoutJournals(
    { label: RETAINED_CHECKOUT_LABEL, runsDirectory: runsDirectory.value },
    runId,
    (id) => orNoExcludedAttempts(HashMap.get(liveAttempts, id))
  );
});

const branchRunId = (
  request: EconomicsScopeRequest
): Effect.Effect<O.Option<string>, YeetEconomicsError, Digest.Digest> =>
  Effect.transposeOption(O.map(request.branch, repoRunArtifactId)).pipe(
    Effect.mapError((cause) =>
      YeetEconomicsError.make({ reason: "run-id", message: "Failed to derive the branch run id.", cause })
    )
  );

const readEconomicsJournals = Effect.fn("Yeet.Economics.read")(function* (
  request: EconomicsScopeRequest
): Effect.fn.Return<
  ReadonlyArray<EconomicsJournal>,
  YeetEconomicsError,
  FileSystem.FileSystem | Path.Path | Digest.Digest
> {
  const checkouts = yield* resolveCheckouts(request);
  const runId = yield* branchRunId(request);
  const nested = yield* Effect.forEach(checkouts, (checkout) => readCheckoutJournals(checkout, runId), {
    concurrency: FLEET_READ_CONCURRENCY,
  });
  const live = A.flatten(nested);
  const retained = request.fleet
    ? yield* readRetainedJournals(request.repoRoot, runId, live)
    : A.empty<FoldedJournal>();
  return A.map(A.appendAll(live, retained), (folded) => folded.journal);
});

/**
 * Operations the economics source provides.
 *
 * **Example** (Describe a scope read)
 *
 * ```ts
 * import { EconomicsScopeRequest } from "@beep/repo-cli/test/Yeet"
 * import type { YeetEconomicsSourceShape } from "@beep/repo-cli/test/Yeet"
 * import * as O from "effect/Option"
 *
 * const request = EconomicsScopeRequest.make({ repoRoot: "/repo", branch: O.none(), fleet: false })
 * const readScope = (source: YeetEconomicsSourceShape) => source.read(request)
 * console.log(readScope.length) // 1
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export interface YeetEconomicsSourceShape {
  readonly read: (request: EconomicsScopeRequest) => Effect.Effect<ReadonlyArray<EconomicsJournal>, YeetEconomicsError>;
}

const makeYeetEconomicsSource: Effect.Effect<
  YeetEconomicsSourceShape,
  never,
  Digest.Digest | FileSystem.FileSystem | Path.Path
> = Effect.map(Effect.context<Digest.Digest | FileSystem.FileSystem | Path.Path>(), (context) => ({
  read: (request: EconomicsScopeRequest) => readEconomicsJournals(request).pipe(Effect.provide(context)),
}));

/**
 * Service boundary that reads a scope's attempt journals (ruling 73).
 *
 * **Details**
 *
 * The default scope is every `.beep/yeet/runs/<runId>/attempts.ndjson` of the
 * checkout plus orphan `verdict.json` files; a branch narrows to that branch's
 * run directory. The fleet adds every sibling `beep-effect*` checkout,
 * `beep-effect*-worktrees/*` lane and `<clone>/.claude/worktrees/*` lane under
 * the projects root, the parent of the clone named by the checkout's `.git`
 * metadata, each labelled by its path relative to that root. A configured fleet
 * roots list (`BEEP_FLEET_ROOTS`, else `roots.json`) replaces that derived root
 * with its own roots, a T3 Code worktree root among them, and admits only
 * checkouts whose clone shares the invoking clone's origin. A checkout
 * reachable through two roots (a symlinked root, a lane listed under two roots)
 * is read once, under the first path that reached it. Symlinked checkouts and
 * run directories and stray files under `runs/` are skipped. The fleet also
 * reads the attempt-journal store's partition for the clone's checkout
 * repository, where removed checkouts' journals are filed, labelled
 * `(retained)`; a retained attempt that a live journal of the same run also
 * holds is read once, from the live journal.
 *
 * A bad journal never fails the read: an unreadable or symlinked file holds no
 * row, and a line that does not decode is skipped. Rows decode through the
 * fields the fold reads, so a row the strict journal schema would reject for
 * another field still counts. The last row of an attempt wins, and a
 * `verdict.json` adds its attempt only when no terminal row names it. `read`
 * fails with reason `no-runs-directory` when a non-fleet scope has no
 * `.beep/yeet/runs`, and with `run-id` when a branch's run id cannot be
 * derived.
 *
 * **Example** (Read the current checkout)
 *
 * ```ts
 * import { EconomicsScopeRequest, YeetEconomicsSource } from "@beep/repo-cli/test/Yeet"
 * import * as Effect from "effect/Effect";
 * import * as O from "effect/Option"
 *
 * const program = Effect.gen(function* () {
 *   const source = yield* YeetEconomicsSource
 *   return yield* source.read(EconomicsScopeRequest.make({ repoRoot: "/repo", branch: O.none(), fleet: false }))
 * })
 * console.log(Effect.isEffect(program)) // true
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export class YeetEconomicsSource extends Context.Service<YeetEconomicsSource, YeetEconomicsSourceShape>()(
  $I`YeetEconomicsSource`,
  { make: makeYeetEconomicsSource }
) {
  /** Live source over the filesystem; `Digest` derives a branch's run id. */
  static readonly layer: Layer.Layer<YeetEconomicsSource, never, Digest.Digest | FileSystem.FileSystem | Path.Path> =
    Layer.effect(YeetEconomicsSource, YeetEconomicsSource.make);
}

const orUnknown: (value: O.Option<string>) => string = O.getOrElse(() => UNKNOWN_KEY);

const asGreen = constant(EconomicsAttemptClass.Enum.green);
const asRed = constant(EconomicsAttemptClass.Enum.red);
const asTerminated = constant(EconomicsAttemptClass.Enum.terminated);

const outcomeClass = YeetOutcome.match({ success: asGreen, failure: asRed });

// MEAS-03: a verdict-less attempt's class, by its termination reason. Only a
// reason that names a failure of the attempt itself is red; every other one
// means the attempt was cut off or its outcome was never recorded. The match
// is exhaustive, so a new reason is classed where it is added.
const terminationReasonClass = YeetAttemptTerminationReason.match({
  success: asTerminated,
  failure: asRed,
  interrupted: asTerminated,
  signal: asTerminated,
  "queued-submitter-death": asTerminated,
  "lease-eviction": asTerminated,
  "owner-dead": asTerminated,
  "legacy-unowned-start": asTerminated,
  "stale-unverifiable-owner": asTerminated,
  "terminal-row-missing": asTerminated,
  "unrecorded-failure": asRed,
  "oom-killed": asTerminated,
  timeout: asTerminated,
  "job-start-failed": asTerminated,
  cancelled: asTerminated,
  "finalizer-missing": asTerminated,
});

// MEAS-03: the class the verdict, else the termination reason, records.
const recordedClass = (attempt: EconomicsAttempt): EconomicsAttemptClass =>
  pipe(
    O.map(attempt.outcome, outcomeClass),
    O.orElse(() => O.map(attempt.terminationReason, terminationReasonClass)),
    O.getOrElse(asRed)
  );

const isFailedLane = (lane: EconomicsLane): boolean => YeetLaneStatus.is.failed(lane.status);

const isMonitorWaitLane = (lane: EconomicsLane): boolean =>
  Str.Equivalence(lane.id, CHECKS_WATCH_LANE_ID) || Str.Equivalence(lane.label, ATTACHED_READY_MONITOR_LABEL);

const isMonitorMode = (attempt: EconomicsAttempt): boolean => O.exists(attempt.mode, YeetRunMode.is.monitor);

// PERIL-11 slice 2: a red came from a monitor wait when it failed at a step and
// every failed lane is a wait lane, so its local work had already finished.
const isMonitorRed = (attempt: EconomicsAttempt): boolean =>
  O.exists(attempt.failureKind, YeetFailureKind.is["step-exit"]) &&
  A.match(A.filter(attempt.lanes, isFailedLane), { onEmpty: constFalse, onNonEmpty: A.every(isMonitorWaitLane) });

// PERIL-11 slice 2: hosted-CI waiting decides no local class. A monitor run is
// the wait's unless the monitor itself failed (a red it did not watch stays
// red); any other attempt is the wait's only when its red came from one.
const isMonitorDecided = (attempt: EconomicsAttempt, recorded: EconomicsAttemptClass): boolean =>
  EconomicsAttemptClass.is.red(recorded) ? isMonitorRed(attempt) : isMonitorMode(attempt);

/**
 * Class one normalized attempt as green, red, terminated apart from reds, or
 * monitor when a monitor wait decided it (MEAS-03, PERIL-11).
 *
 * **Details**
 *
 * The verdict's outcome decides when there is one. A verdict-less attempt is
 * red only when its termination reason names a failure of the attempt itself
 * (`unrecorded-failure`, the legacy `failure`); any other reason is a
 * termination. An attempt with neither an outcome nor a reason stays red.
 *
 * Hosted-CI waiting then decides no local class. A `monitor`-mode run is
 * `monitor` whatever it watched, unless the monitor itself failed: a handler
 * error, a verdict-less red or a failed lane that is not a wait keeps it red.
 * Any other red is `monitor` when its failure is a step exit and every failed
 * lane is a monitor wait lane (the checks watch, the attached readiness loop),
 * so its local work had finished before the wait reported red.
 *
 * **Example** (An interrupted attempt is not a red)
 *
 * ```ts
 * import { EconomicsAttempt, economicsAttemptClass } from "@beep/repo-cli/test/Yeet"
 * import * as O from "effect/Option"
 *
 * const interrupted = EconomicsAttempt.make({
 *   attemptId: "attempt-1",
 *   mode: O.some("final-check"),
 *   outcome: O.none(),
 *   failureKind: O.none(),
 *   elapsedMs: O.some(240000),
 *   terminationReason: O.some("interrupted"),
 *   lanes: [],
 * })
 * console.log(economicsAttemptClass(interrupted)) // "terminated"
 * ```
 *
 * **Example** (A red check a monitor run watched is the wait's)
 *
 * ```ts
 * import { EconomicsAttempt, EconomicsLane, economicsAttemptClass } from "@beep/repo-cli/test/Yeet"
 * import * as O from "effect/Option"
 *
 * const watch = EconomicsLane.make({
 *   id: "monitor:02-pr-checks-watch",
 *   label: "monitor:pr-checks:watch",
 *   status: "failed",
 *   durationMs: O.some(900000),
 * })
 * const watched = EconomicsAttempt.make({
 *   attemptId: "attempt-2",
 *   mode: O.some("monitor"),
 *   outcome: O.some("failure"),
 *   failureKind: O.some("step-exit"),
 *   elapsedMs: O.some(902000),
 *   terminationReason: O.none(),
 *   lanes: [watch],
 * })
 * console.log(economicsAttemptClass(watched)) // "monitor"
 * ```
 *
 * @param attempt - A loader-normalized row with its outcome, termination reason, mode and lanes.
 * @returns `green`, `red`, `terminated` or `monitor`.
 * @category utilities
 * @since 0.0.0
 */
export const economicsAttemptClass = (attempt: EconomicsAttempt): EconomicsAttemptClass => {
  const recorded = recordedClass(attempt);
  return isMonitorDecided(attempt, recorded) ? EconomicsAttemptClass.Enum.monitor : recorded;
};

const isRed = flow(economicsAttemptClass, EconomicsAttemptClass.is.red);
const isTerminated = flow(economicsAttemptClass, EconomicsAttemptClass.is.terminated);
const isMonitorClassed = flow(economicsAttemptClass, EconomicsAttemptClass.is.monitor);
// The attempts that ran to their end: a verdict, or a verdict-less red. A
// termination, and a monitor run stopped before its verdict, ran only until
// they were cut off.
const ranToEnd = (attempt: EconomicsAttempt): boolean => O.isSome(attempt.outcome) || isRed(attempt);

const modeDurationOrder = Order.combine(
  Order.mapInput(Order.flip(Order.Number), (row: EconomicsModeDurationRow) => row.attempts),
  Order.mapInput(Order.String, (row: EconomicsModeDurationRow) => row.mode)
);

const monitorWaitMs = (attempt: EconomicsAttempt): number =>
  pipe(
    A.filter(attempt.lanes, isMonitorWaitLane),
    A.map((lane) => lane.durationMs),
    A.getSomes,
    A.filter(Num.isGreaterThanOrEqualTo(0)),
    Num.sumAll
  );

const localWorkElapsedMs = (attempt: EconomicsAttempt): O.Option<number> =>
  O.map(attempt.elapsedMs, Num.subtract(monitorWaitMs(attempt)));

// MEAS-03 and PERIL-11: one row per run mode. The sample is the local work of
// the attempts that ran to their end, when it is non-negative; a cut-off
// attempt ran only until it was stopped, so it is counted beside the sample.
const modeDurationRow = ([mode, members]: readonly [string, ReadonlyArray<EconomicsAttempt>]) => {
  const sample = A.filter(
    A.getSomes(A.map(A.filter(members, ranToEnd), localWorkElapsedMs)),
    Num.isGreaterThanOrEqualTo(0)
  );
  return EconomicsModeDurationRow.make({
    mode,
    attempts: A.length(members),
    redAttempts: A.countBy(members, isRed),
    terminatedAttempts: A.countBy(members, isTerminated),
    monitorAttempts: A.countBy(members, isMonitorClassed),
    measuredAttempts: A.length(sample),
    p50ElapsedMs: roundedRank(sample, 0.5),
    p95ElapsedMs: roundedRank(sample, 0.95),
  });
};

const modeDurations = (attempts: ReadonlyArray<EconomicsAttempt>): ReadonlyArray<EconomicsModeDurationRow> =>
  A.sort(
    A.map(R.toEntries(A.groupBy(attempts, (attempt) => orUnknown(attempt.mode))), modeDurationRow),
    modeDurationOrder
  );

/**
 * Fold normalized journals into one row per run mode.
 *
 * **Details**
 *
 * Pure: the same journals always give the same rows. A row measures local
 * work, an attempt's elapsed time less its monitor wait, over the attempts
 * that ran to their end; percentiles are nearest rank rounded with
 * `Math.round`.
 *
 * **Example** (A report over no journals)
 *
 * ```ts
 * import { buildYeetEconomicsReport } from "@beep/repo-cli/test/Yeet"
 *
 * console.log(buildYeetEconomicsReport([]).modeDurations.length) // 0
 * ```
 *
 * @param journals - The scope's normalized journals.
 * @returns One row per run mode.
 * @category utilities
 * @since 0.0.0
 */
export const buildYeetEconomicsReport = (journals: ReadonlyArray<EconomicsJournal>): YeetEconomicsReport =>
  YeetEconomicsReport.make({ modeDurations: modeDurations(A.flatMap(journals, (journal) => journal.attempts)) });

const locateRepoRoot: Effect.Effect<string, YeetEconomicsError, FileSystem.FileSystem> = findRepoRoot().pipe(
  Effect.mapError((cause) =>
    YeetEconomicsError.make({ reason: "repo-root", message: "Failed to locate repo root.", cause })
  )
);

const isNoRunsDirectory = (error: YeetEconomicsError): boolean =>
  YeetEconomicsErrorReason.is["no-runs-directory"](error.reason);

/**
 * Read one scope's attempt journals and fold them into its report.
 *
 * **Details**
 *
 * A checkout with no `.beep/yeet/runs` folds to an empty report rather than
 * failing. Every other {@link YeetEconomicsError} cause (a failed run-id
 * derivation, no repo root) fails the read.
 *
 * **Example** (Build the collector effect)
 *
 * ```ts
 * import { collectYeetEconomicsReport, YeetEconomicsOptions } from "@beep/repo-cli/test/Yeet"
 * import * as Effect from "effect/Effect";
 * import * as O from "effect/Option"
 *
 * const read = collectYeetEconomicsReport(YeetEconomicsOptions.make({ json: false, branch: O.none(), fleet: true }))
 * console.log(Effect.isEffect(read)) // true
 * ```
 *
 * @param options - The scope to read; `json` is ignored.
 * @param repoRoot - Where the checkout root comes from; defaults to the git root of the working directory.
 * @returns The folded economics report.
 * @category services
 * @since 0.0.0
 */
export const collectYeetEconomicsReport = Effect.fn("Yeet.collectEconomicsReport")(function* (
  options: YeetEconomicsOptions,
  repoRoot: Effect.Effect<string, YeetEconomicsError, FileSystem.FileSystem> = locateRepoRoot
): Effect.fn.Return<YeetEconomicsReport, YeetEconomicsError, FileSystem.FileSystem | YeetEconomicsSource> {
  const source = yield* YeetEconomicsSource;
  const checkoutRoot = yield* repoRoot;
  const journals = yield* source
    .read(EconomicsScopeRequest.make({ repoRoot: checkoutRoot, branch: options.branch, fleet: options.fleet }))
    .pipe(Effect.catchIf(isNoRunsDirectory, () => Effect.succeed(A.empty<EconomicsJournal>())));
  return buildYeetEconomicsReport(journals);
});

/**
 * Provide the live source of the checkout and fleet attempt journals.
 *
 * **Example** (Provide the source to a collector)
 *
 * ```ts
 * import { collectYeetEconomicsReport, provideYeetEconomicsSources, YeetEconomicsOptions } from "@beep/repo-cli/test/Yeet"
 * import * as Effect from "effect/Effect";
 * import * as O from "effect/Option"
 *
 * const read = provideYeetEconomicsSources(
 *   collectYeetEconomicsReport(YeetEconomicsOptions.make({ json: false, branch: O.none(), fleet: true }))
 * )
 * console.log(Effect.isEffect(read)) // true
 * ```
 *
 * @param effect - An effect that reads the economics source.
 * @returns The effect with its source provided.
 * @category layers
 * @since 0.0.0
 */
export const provideYeetEconomicsSources = <A>(
  effect: Effect.Effect<A, YeetEconomicsError, FileSystem.FileSystem | YeetEconomicsSource>
): Effect.Effect<A, YeetEconomicsError, FileSystem.FileSystem | Path.Path | Digest.Digest> =>
  Effect.provideServiceEffect(effect, YeetEconomicsSource, YeetEconomicsSource.make);

/**
 * Canonicalize an origin URL for fleet membership: SCP and URL spellings of
 * one remote compare equal, and a local path keeps only its trailing slash and
 * `.git` stripped.
 *
 * **Example** (Two spellings, one origin)
 *
 * ```ts
 * import { canonicalFleetOrigin } from "@beep/repo-cli/test/Yeet"
 *
 * console.log(canonicalFleetOrigin("git@github.com:o/r.git") === canonicalFleetOrigin("https://github.com/o/r"))
 * // true
 * ```
 *
 * @param url - A remote URL, SCP-style remote, or local path.
 * @returns The comparison key for fleet origin matching.
 * @category formatting
 * @since 0.0.0
 */
export const canonicalFleetOrigin = (url: string): string => {
  const trimmed = canonicalRepositoryIdentity(url);
  const withoutSlash = Str.endsWith("/")(trimmed) ? Str.slice(0, -1)(trimmed) : trimmed;
  return Str.endsWith(".git")(withoutSlash) ? Str.slice(0, -4)(withoutSlash) : withoutSlash;
};

const readCloneFleetOrigin = Effect.fn("FleetRoots.readCloneOrigin")(function* (clone: string) {
  const url = yield* readCloneOriginUrl(clone);
  return O.map(url, canonicalFleetOrigin);
});
