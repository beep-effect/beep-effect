/**
 * The workstation session ledger: an append-only JSON Lines file per
 * repository under the beep state root, shared by every clone and lane on the
 * machine.
 *
 * @packageDocumentation
 * @since 0.0.0
 */
import { Git } from "@beep/git/Git";
import { GitCommand } from "@beep/git/GitCommand";
import { $RepoCliId } from "@beep/identity/packages";
import * as A from "effect/Array";
import * as Config from "effect/Config";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { flow } from "effect/Function";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as S from "effect/Schema";
import { adaptGitKitError } from "../../internal/repo-run/GitExec.ts";
import {
  makeJsonLinesStore,
  makeMemoryJsonLinesStore,
  partitionJsonLines,
} from "../../internal/state/JsonLinesStore.ts";
import {
  CheckoutRepository,
  repositoryJsonLinesFileName,
  resolveWorkstationStateDir,
} from "../../internal/state/WorkstationState.ts";
import { PrNumber } from "../Yeet/internal/Provenance.ts";
import { detectCheckoutRepository } from "../Yeet/internal/ProvenanceFooter.ts";
import { SessionLedgerError, sessionStatePlatformError, sessionUsageError } from "./Session.errors.ts";
import {
  openSessionRows,
  SessionLedgerRow,
  SessionLedgerRowJson,
  SessionLedgerState,
  SessionRole,
} from "./Session.schemas.ts";
import type { GitCommandErrorAdapter } from "../../internal/repo-run/GitExec.ts";
import type { PrProvenanceHarness } from "../Yeet/internal/Provenance.ts";

const $I = $RepoCliId.create("commands/Session/SessionLedger.service");
const equivalentRepository = S.toEquivalence(CheckoutRepository);

/**
 * Service contract: append a row, or list every row of one repository.
 *
 * **Example** (Describe a list)
 *
 * ```ts
 * import { CheckoutRepository } from "@beep/repo-cli/test/Session"
 * import type { SessionLedgerShape } from "@beep/repo-cli/test/Session"
 *
 * const repository = CheckoutRepository.make({ host: "github.com", owner: "beep-effect", name: "beep-effect" })
 * const listAll = (ledger: SessionLedgerShape) => ledger.list(repository)
 * console.log(listAll.length) // 1
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export interface SessionLedgerShape {
  readonly append: (row: SessionLedgerRow) => Effect.Effect<void, SessionLedgerError>;
  readonly list: (repository: CheckoutRepository) => Effect.Effect<ReadonlyArray<SessionLedgerRow>, SessionLedgerError>;
}

/**
 * Context tag for the session ledger.
 *
 * **Example** (Request the ledger)
 *
 * ```ts
 * import { SessionLedger } from "@beep/repo-cli/test/Session"
 * import * as Effect from "effect/Effect"
 *
 * console.log(Effect.isEffect(Effect.gen(function* () { return yield* SessionLedger }))) // true
 * ```
 *
 * @category services
 * @since 0.0.0
 */
export class SessionLedger extends Context.Service<SessionLedger, SessionLedgerShape>()($I`SessionLedger`) {}

class DecodedSessionLedger extends S.Opaque<DecodedSessionLedger, { readonly brand: unique symbol }>()(
  S.Struct({ rows: S.Array(SessionLedgerRow), corruptLineCount: S.Finite }).pipe(
    $I.annoteSchema("DecodedSessionLedger", {
      description: "Decoded session rows and count of corrupt JSON Lines entries.",
    })
  )
) {}

/**
 * Parse JSON Lines ledger content, keeping the rows that decode and counting
 * the non-empty lines that do not.
 *
 * **Example** (Count a corrupt line)
 *
 * ```ts
 * import { decodeSessionLedger } from "@beep/repo-cli/test/Session"
 *
 * console.log(decodeSessionLedger("not-json\n").corruptLineCount) // 1
 * ```
 *
 * @param content - The raw file content.
 * @returns The decoded rows and the corrupt-line count.
 * @category parsing
 * @since 0.0.0
 */
export const decodeSessionLedger = (content: string): DecodedSessionLedger =>
  DecodedSessionLedger.make(partitionJsonLines(SessionLedgerRowJson.decodeOption)(content));

/**
 * The ledger file name for a repository.
 *
 * **Example** (Name the file)
 *
 * ```ts
 * import { CheckoutRepository, sessionLedgerFileName } from "@beep/repo-cli/test/Session"
 *
 * console.log(sessionLedgerFileName(CheckoutRepository.make({ host: "github.com", owner: "beep-effect", name: "beep-effect" })))
 * // "github.com__beep-effect__beep-effect.jsonl"
 * ```
 *
 * @param repository - The checkout repository the ledger belongs to.
 * @returns A JSON Lines file name with no local data in it.
 * @category formatting
 * @since 0.0.0
 */
export const sessionLedgerFileName: (repository: CheckoutRepository) => string = repositoryJsonLinesFileName;

/**
 * The session state directory the ledger and presence stores share:
 * `BEEP_SESSION_STATE_ROOT`, else `<state>/beep/sessions`.
 *
 * **Example** (Build the resolver effect)
 *
 * ```ts
 * import { sessionStateDirectory } from "@beep/repo-cli/test/Session"
 * import * as Effect from "effect/Effect"
 *
 * console.log(Effect.isEffect(sessionStateDirectory)) // true
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export const sessionStateDirectory = resolveWorkstationStateDir({
  override: "BEEP_SESSION_STATE_ROOT",
  store: "sessions",
});

/**
 * Build the filesystem-backed ledger.
 *
 * **Example** (Build the live ledger effect)
 *
 * ```ts
 * import { makeSessionLedgerLive } from "@beep/repo-cli/test/Session"
 * import * as Effect from "effect/Effect"
 *
 * console.log(Effect.isEffect(makeSessionLedgerLive())) // true
 * ```
 *
 * @category constructors
 * @since 0.0.0
 */
export const makeSessionLedgerLive = Effect.fn("SessionLedger.makeLive")(function* () {
  const store = yield* makeJsonLinesStore({
    directory: yield* sessionStateDirectory,
    fileName: sessionLedgerFileName,
    partitionOf: (row: SessionLedgerRow) => row.repository,
    encode: flow(
      SessionLedgerRowJson.encode,
      Effect.mapError((cause) =>
        SessionLedgerError.make({ reason: "decode", message: "Failed to encode the session ledger row.", cause })
      )
    ),
    decodeOption: SessionLedgerRowJson.decodeOption,
    onPlatformError: sessionStatePlatformError,
    label: { scope: "session", noun: "ledger" },
  });
  return SessionLedger.of(store);
});

/**
 * Live filesystem ledger layer.
 *
 * **Example** (Provide the live ledger)
 *
 * ```ts
 * import { layerSessionLedgerLive, SessionLedger } from "@beep/repo-cli/test/Session"
 * import * as Effect from "effect/Effect"
 *
 * const program = Effect.gen(function* () { return yield* SessionLedger }).pipe(Effect.provide(layerSessionLedgerLive))
 * console.log(Effect.isEffect(program)) // true
 * ```
 *
 * @category layers
 * @since 0.0.0
 */
export const layerSessionLedgerLive = Layer.effect(SessionLedger, makeSessionLedgerLive());

/**
 * In-memory ledger layer for tests.
 *
 * **Example** (Provide the memory layer)
 *
 * ```ts
 * import { layerSessionLedgerMemory, SessionLedger } from "@beep/repo-cli/test/Session"
 * import * as Effect from "effect/Effect"
 *
 * const program = Effect.gen(function* () { return yield* SessionLedger }).pipe(Effect.provide(layerSessionLedgerMemory))
 * console.log(Effect.isEffect(program)) // true
 * ```
 *
 * @category testing
 * @since 0.0.0
 */
export const layerSessionLedgerMemory = Layer.effect(
  SessionLedger,
  makeMemoryJsonLinesStore({
    partitionOf: (row: SessionLedgerRow) => row.repository,
    samePartition: equivalentRepository,
  }).pipe(Effect.map(SessionLedger.of))
);

const gitAdapter: GitCommandErrorAdapter<SessionLedgerError> = {
  onSpawnFailure: (commandLine) => (cause) =>
    SessionLedgerError.make({ reason: "git", message: `spawn ${commandLine}: ${String(cause)}` }),
  onNonZeroExit: ({ commandLine, exitCode }) =>
    SessionLedgerError.make({ reason: "git", message: `${commandLine} exited with ${exitCode}` }),
  onTruncated: O.none(),
};

/**
 * The checkout facts a ledger row is stamped with.
 *
 * **Example** (Describe a checkout)
 *
 * ```ts
 * import { CheckoutRepository } from "@beep/repo-cli/test/Session"
 * import type { SessionCheckoutFacts } from "@beep/repo-cli/test/Session"
 *
 * const facts: SessionCheckoutFacts = {
 *   repository: CheckoutRepository.make({ host: "github.com", owner: "beep-effect", name: "beep-effect" }),
 *   clone: "/work/beep-effect",
 *   checkout: "/work/beep-effect-worktrees/lane",
 *   lane: "lane",
 *   branch: "feat/lane",
 * }
 * console.log(facts.lane) // "lane"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const SessionCheckoutFacts = S.Struct({
  branch: S.String,
  checkout: S.String,
  clone: S.String,
  lane: S.String,
  repository: CheckoutRepository,
}).pipe($I.annoteSchema("SessionCheckoutFacts", { description: "Repository and checkout facts probed from Git." }));

/**
 * @category models
 * @since 0.0.0
 */
export type SessionCheckoutFacts = typeof SessionCheckoutFacts.Type;

/**
 * Read the repository, owning clone, checkout, lane name, and branch of a
 * git working directory.
 *
 * **Example** (Build the probe effect)
 *
 * ```ts
 * import { sessionCheckoutFacts } from "@beep/repo-cli/test/Session"
 * import * as Effect from "effect/Effect"
 *
 * console.log(Effect.isEffect(sessionCheckoutFacts("/work/beep-effect"))) // true
 * ```
 *
 * @param cwd - Any directory inside the checkout.
 * @returns The facts, or a git error when the directory has no parsable origin.
 * @category utilities
 * @since 0.0.0
 */
export const sessionCheckoutFacts = Effect.fn("SessionLedger.checkoutFacts")(function* (cwd: string) {
  const path = yield* Path.Path;
  const repository = yield* detectCheckoutRepository(cwd).pipe(
    Effect.mapError((error) => SessionLedgerError.make({ reason: "git", message: error.message, cause: error }))
  );
  const git = yield* Git;
  const pipe1 = yield* git.repoRoot(cwd).pipe(Effect.mapError(adaptGitKitError(GitCommand.repoRoot(), gitAdapter)));
  const checkout = path.resolve(pipe1);
  const common = yield* git.commonDir(cwd).pipe(Effect.mapError(adaptGitKitError(GitCommand.commonDir(), gitAdapter)));
  // `rev-parse --abbrev-ref HEAD` printed the literal `HEAD` when detached; the kit reads that as none.
  const branch = yield* git.currentBranch(cwd).pipe(
    Effect.mapBoth({
      onFailure: adaptGitKitError(GitCommand.currentBranch(), gitAdapter),
      onSuccess: O.getOrElse(() => "HEAD"),
    })
  );
  const facts: SessionCheckoutFacts = {
    repository,
    clone: path.dirname(path.resolve(common)),
    checkout,
    lane: path.basename(checkout),
    branch,
  };
  return facts;
});

const optionalConfigString = (name: string): Effect.Effect<O.Option<string>> =>
  Config.option(Config.String(name)).pipe(Effect.orElseSucceed(O.none));

/**
 * The harness running this process and its session id, from the environment
 * Claude Code and Codex export to their tool shells.
 *
 * **Example** (Build the probe effect)
 *
 * ```ts
 * import { sessionHarness } from "@beep/repo-cli/test/Session"
 * import * as Effect from "effect/Effect"
 *
 * console.log(Effect.isEffect(sessionHarness)) // true
 * ```
 *
 * @category utilities
 * @since 0.0.0
 */
export const sessionHarness: Effect.Effect<{
  readonly harness: PrProvenanceHarness;
  readonly sessionId: O.Option<string>;
}> = Effect.gen(function* () {
  const claude = yield* optionalConfigString("CLAUDE_CODE_SESSION_ID");
  if (O.isSome(claude)) return { harness: "claude-code" as const, sessionId: claude };
  const codex = yield* optionalConfigString("CODEX_THREAD_ID");
  if (O.isSome(codex)) return { harness: "codex" as const, sessionId: codex };
  return { harness: "unknown" as const, sessionId: O.none<string>() };
});

/**
 * What a `session note` says, before it is stamped with checkout facts. A row
 * written for another checkout (`checkoutOverride`) names that checkout's
 * branch too (`branchOverride`); otherwise the branch comes from `cwd`.
 *
 * **Example** (Describe a note)
 *
 * ```ts
 * import type { SessionNoteInput } from "@beep/repo-cli/test/Session"
 * import * as O from "effect/Option"
 *
 * const input: SessionNoteInput = { cwd: "/work/beep-effect", state: "open", next: "resume", summary: O.none(), pr: O.none() }
 * console.log(input.state) // "open"
 * ```
 *
 * @category models
 * @since 0.0.0
 */
export const SessionNoteInput = S.Struct({
  branchOverride: S.String.pipe(S.Option, S.optionalKey),
  checkoutOverride: S.String.pipe(S.Option, S.optionalKey),
  cwd: S.String,
  next: S.String,
  pr: S.Option(PrNumber),
  role: SessionRole.pipe(S.Option, S.optionalKey),
  state: SessionLedgerState,
  summary: S.Option(S.String),
}).pipe(
  $I.annoteSchema("SessionNoteInput", { description: "Session note input before checkout provenance is stamped." })
);

/**
 * @category models
 * @since 0.0.0
 */
export type SessionNoteInput = typeof SessionNoteInput.Type;

/**
 * Stamp a ledger row with the checkout's facts, the harness identity, and the
 * clock, without writing it.
 *
 * **Example** (Build the row effect)
 *
 * ```ts
 * import { buildSessionRow } from "@beep/repo-cli/test/Session"
 * import * as Effect from "effect/Effect"
 * import * as O from "effect/Option"
 *
 * const row = buildSessionRow({ cwd: "/work/beep-effect", state: "open", next: "resume", summary: O.none(), pr: O.none() })
 * console.log(Effect.isEffect(row)) // true
 * ```
 *
 * @param input - Where the session is and what it says.
 * @returns The row to append.
 * @category commands
 * @since 0.0.0
 */
export const buildSessionRow = Effect.fn("SessionLedger.buildRow")(function* (input: SessionNoteInput) {
  const facts = yield* sessionCheckoutFacts(input.cwd);
  const identity = yield* sessionHarness;
  const path = yield* Path.Path;
  const checkout = O.getOrElse(input.checkoutOverride ?? O.none<string>(), () => facts.checkout);
  return SessionLedgerRow.make({
    schemaVersion: "session-ledger/v1",
    repository: facts.repository,
    clone: facts.clone,
    checkout,
    lane: path.basename(checkout),
    branch: O.getOrElse(input.branchOverride ?? O.none<string>(), () => facts.branch),
    state: input.state,
    next: input.next,
    summary: input.summary,
    pr: input.pr,
    harness: identity.harness,
    sessionId: identity.sessionId,
    recordedAt: yield* DateTime.now,
    role: input.role ?? O.none<SessionRole>(),
  });
});

/**
 * Stamp a row for a checkout and append it to the ledger in context.
 *
 * **Example** (Build the write effect)
 *
 * ```ts
 * import { noteSession } from "@beep/repo-cli/test/Session"
 * import * as Effect from "effect/Effect"
 * import * as O from "effect/Option"
 *
 * const write = noteSession({ cwd: "/work/beep-effect", state: "open", next: "resume", summary: O.none(), pr: O.none() })
 * console.log(Effect.isEffect(write)) // true
 * ```
 *
 * @param input - Where the session is and what it says.
 * @returns The appended row.
 * @category commands
 * @since 0.0.0
 */
export const noteSession = Effect.fn("SessionLedger.note")(function* (input: SessionNoteInput) {
  const built = yield* buildSessionRow(input);
  const ledger = yield* SessionLedger;
  // A note that omits --role keeps the checkout's current role, so a routine
  // closeout note by the orchestrator does not silently drop its claim. Only
  // `--role member` or a `done` row releases it.
  const row =
    O.isSome(built.role) || SessionLedgerState.is.done(built.state)
      ? built
      : SessionLedgerRow.make({
          ...built,
          role: yield* Effect.map(ledger.list(built.repository), (value) => inheritedRole(value, built.checkout)),
        });
  yield* ledger.append(row);
  return row;
});

/**
 * Note a checkout that no longer exists from any checkout of the same
 * repository, so a lane removed outside `yeet sweep`, `worktree remove` or the
 * reaper (a harness deleting its own worktree) can still be closed.
 *
 * **Details**
 *
 * The target must be gone from disk and must have a live row: a checkout that
 * still exists is noted from inside it, so one session cannot overwrite
 * another live session's row. The new row keeps the live row's branch, and its
 * pull request unless `pr` names one.
 *
 * **Gotchas**
 *
 * The ledger is a lock-free append-only log, so both conditions are checked
 * again just before the append, and the note is refused if the path came back
 * or the live row changed while the row was built. That shrinks the race with a
 * session recreating the same path to the append itself; it does not remove it.
 *
 * **Example** (Build the effect)
 *
 * ```ts
 * import { noteVanishedCheckout } from "@beep/repo-cli/test/Session"
 * import * as Effect from "effect/Effect"
 * import * as O from "effect/Option"
 *
 * const write = noteVanishedCheckout({ cwd: "/work/beep-effect", checkout: "/work/lane", state: "done", next: "merged", summary: O.none(), pr: O.none() })
 * console.log(Effect.isEffect(write)) // true
 * ```
 *
 * @param input - The note, the checkout it runs from, and the vanished checkout it closes.
 * @returns The appended row.
 * @category commands
 * @since 0.0.0
 */
export const noteVanishedCheckout = Effect.fn("SessionLedger.noteVanished")(function* (
  input: Omit<SessionNoteInput, "checkoutOverride" | "branchOverride"> & { readonly checkout: string }
) {
  const path = yield* Path.Path;
  const ledger = yield* SessionLedger;
  const facts = yield* sessionCheckoutFacts(input.cwd);
  const target = path.resolve(input.cwd, input.checkout);
  const live = yield* vanishedLiveRow(target, facts.repository);
  const built = yield* buildSessionRow({
    ...input,
    pr: O.orElse(input.pr, () => live.pr),
    checkoutOverride: O.some(target),
    branchOverride: O.some(live.branch),
  });
  const row =
    O.isSome(built.role) || SessionLedgerState.is.done(built.state)
      ? built
      : SessionLedgerRow.make({ ...built, role: live.role });
  const current = yield* vanishedLiveRow(target, facts.repository);
  if (!sameLedgerRow(current, live)) {
    return yield* sessionUsageError(
      `${target} gained a newer row while this note was built; read \`session open\` again.`
    );
  }
  yield* ledger.append(row);
  return row;
});

const sameLedgerRow = S.toEquivalence(SessionLedgerRow);

const vanishedLiveRow = Effect.fn("SessionLedger.vanishedLiveRow")(function* (
  target: string,
  repository: CheckoutRepository
) {
  const fs = yield* FileSystem.FileSystem;
  const ledger = yield* SessionLedger;
  const present = yield* fs.exists(target).pipe(Effect.mapError(sessionStatePlatformError));
  if (present) {
    return yield* sessionUsageError(`${target} still exists; run \`session note\` from inside it.`);
  }
  const rows = yield* ledger.list(repository);
  const live = A.findFirst(openSessionRows(rows), (row) => row.checkout === target);
  if (O.isNone(live)) {
    return yield* sessionUsageError(`no live session row names ${target}.`);
  }
  return live.value;
});

const inheritedRole = (rows: ReadonlyArray<SessionLedgerRow>, checkout: string): O.Option<SessionRole> =>
  A.findFirst(openSessionRows(rows), (row) => row.checkout === checkout).pipe(O.flatMap((row) => row.role));

/**
 * Record that a checkout's work is done. `executeSweep` calls this for
 * `sweep`, `sweep --retire`, `merge`, and `monitor --until-merged` once it
 * has observed the pull request MERGED, and `worktree remove` calls it with
 * its own `next` line once the checkout is gone, so a removed lane never stays
 * in `session open` as a live row. Best effort: a missing ledger, a
 * missing or unparsable origin, or an unreadable checkout never fails the caller.
 *
 * **Example** (Build the effect)
 *
 * ```ts
 * import { recordSweepDone } from "@beep/repo-cli/test/Session"
 * import * as Effect from "effect/Effect"
 *
 * console.log(Effect.isEffect(recordSweepDone({ gitCwd: "/work/beep-effect", checkout: "/work/lane", branch: "feat/x" }))) // true
 * ```
 *
 * @param input - The clone to probe git in, the checkout the row is for, the merged branch, and an optional
 *   `next` line that replaces the default `merged and swept <branch>`.
 * @category commands
 * @since 0.0.0
 */
export const recordSweepDone = Effect.fn("SessionLedger.recordSweepDone")(function* (input: {
  readonly gitCwd: string;
  readonly checkout: string;
  readonly branch: string;
  readonly next?: string | undefined;
}) {
  yield* Effect.gen(function* () {
    const row = yield* buildSessionRow({
      cwd: input.gitCwd,
      state: "done",
      next: input.next ?? `merged and swept ${input.branch}`,
      summary: O.none(),
      pr: O.none(),
      checkoutOverride: O.some(input.checkout),
      branchOverride: O.some(input.branch),
    });
    const ledger = yield* makeSessionLedgerLive();
    yield* ledger.append(row);
  }).pipe(Effect.ignore);
});
