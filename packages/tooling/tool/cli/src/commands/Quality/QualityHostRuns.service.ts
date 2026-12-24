/**
 * Per-user host registry shared by local quality and check commands.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as A from "effect/Array";
import * as Clock from "effect/Clock";
import * as Console from "effect/Console";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { flow, pipe } from "effect/Function";
import * as HashSet from "effect/HashSet";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import * as Random from "effect/Random";
import * as R from "effect/Record";
import * as Ref from "effect/Ref";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { invokerAncestryPids } from "../../internal/repo-run/ProcessAttachment.ts";
import {
  ProcessIdentityStatus,
  processIdentityStatus,
  processStartTimeForPid,
} from "../../internal/repo-run/ProcessIdentity.ts";
import {
  QualityHostRunAdmission,
  QualityHostRunRecord,
  QualityHostRunRecordJson,
  QualityHostRunSlot,
} from "./Quality.schemas.ts";
import type * as PlatformError from "effect/PlatformError";
import type * as Scope from "effect/Scope";
import type { QualityHostBudgetFile } from "./Quality.schemas.ts";

/**
 * Environment name that carries a live host registration to child processes.
 *
 * **Example** (Read the variable name)
 *
 * ```ts
 * import { QUALITY_HOST_RUN_ENV } from "@beep/repo-cli/commands/Quality/QualityHostRuns.service"
 *
 * console.log(QUALITY_HOST_RUN_ENV) // "BEEP_HOST_RUN"
 * ```
 *
 * @category configuration
 * @since 0.0.0
 */
export const QUALITY_HOST_RUN_ENV = "BEEP_HOST_RUN";

const holderEnv = QUALITY_HOST_RUN_ENV;
const maxMissedScans = 12;
const bornAheadOfAll = 0;
const initPid = 1;
const unknownPeersDivisor = 2;
const heartbeat = Duration.toMillis(Duration.minutes(5));
const limit = Duration.toMillis(Duration.hours(1));
const registryDeadline = Duration.seconds(2);
// decision: host-run-birth-order-settles
const birthOrderSettles = Duration.millis(50);
// decision: host-run-empty-file-grace
const emptyFileGraceMillis = Duration.toMillis(Duration.seconds(10));
const holderCommandLength = 80;
const runLifetimeMillis = Duration.toMillis(Duration.hours(2));
const decodeRunPid = S.decodeUnknownOption(
  S.NumberFromString.check(S.isInt(), S.isBetween({ minimum: 1, maximum: 2_147_483_647 }))
);
const runPidFromName = flow(Str.match(/^([0-9]+)(?:-|$)/u), O.flatMap(A.get(1)), O.flatMap(decodeRunPid));

const encodeRecord = S.encodeEffect(QualityHostRunRecordJson);
const decodeRecord = S.decodeUnknownOption(QualityHostRunRecordJson);
const unrecordedRun = QualityHostRunRecord.make({ light: false });
const recordFromText = (text: string) => (Str.isEmpty(text) ? O.some(unrecordedRun) : decodeRecord(text));

type HostRunRegistration = {
  readonly folder: string;
  readonly name: string;
  readonly file: string;
  readonly record: QualityHostRunRecord;
  readonly kept: Ref.Ref<O.Option<QualityHostRunRecord>>;
};

type HostRunEntry = {
  readonly name: string;
  readonly pid: number;
  readonly status: ProcessIdentityStatus;
  readonly light: boolean;
  readonly slot: QualityHostRunSlot;
  readonly since: O.Option<number>;
  readonly identityVerified: boolean;
};

type HostRunGroup = {
  readonly holder: string;
  readonly born: number;
  readonly light: boolean;
  readonly members: ReadonlyArray<HostRunEntry>;
};

type HostRunCensus = { readonly groups: ReadonlyArray<HostRunGroup>; readonly parent: O.Option<HostRunGroup> };

const isAlive = (entry: HostRunEntry): boolean => ProcessIdentityStatus.is.alive(entry.status);

const isThisProcess = (entry: HostRunEntry): boolean => entry.pid === process.pid && isAlive(entry);

const hasEnded = (input: {
  readonly status: ProcessIdentityStatus;
  readonly age: number;
  readonly text: O.Option<string>;
}): boolean => {
  if (input.age >= runLifetimeMillis) return true;
  const mayBeUnwritten = O.exists(input.text, Str.isEmpty) && input.age < emptyFileGraceMillis;
  return ProcessIdentityStatus.is.dead(input.status) && !mayBeUnwritten;
};

const statusOfRecordedRun = (
  pid: number,
  record: O.Option<QualityHostRunRecord>,
  namespace: O.Option<string>
): Effect.Effect<ProcessIdentityStatus, never, FileSystem.FileSystem> =>
  pipe(
    record,
    O.filter((run) => !O.exists(run.namespace, (recorded) => !O.contains(namespace, recorded))),
    O.match({
      onNone: () => Effect.succeed(ProcessIdentityStatus.Enum.unknown),
      onSome: (run) => processIdentityStatus({ pid, procStart: O.getOrElse(run.start, () => "") }),
    })
  );

const unreadableHostRun = (
  name: string,
  pid: number,
  own: string,
  error: PlatformError.PlatformError
): Effect.Effect<O.Option<HostRunEntry>, PlatformError.PlatformError> => {
  if (error.reason._tag === "NotFound") return Effect.succeedNone;
  if (name === own) return Effect.fail(error);
  return Effect.succeedSome({
    name,
    pid,
    status: ProcessIdentityStatus.Enum.unknown,
    light: false,
    slot: QualityHostRunSlot.make({ holder: name, born: bornAheadOfAll }),
    since: O.none(),
    identityVerified: false,
  });
};

const readHostRun = Effect.fnUntraced(function* (
  run: HostRunRegistration,
  name: string,
  pid: number
): Effect.fn.Return<O.Option<HostRunEntry>, PlatformError.PlatformError, FileSystem.FileSystem | Path.Path> {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const file = path.join(run.folder, name);
  const read = yield* Effect.result(fs.stat(file));
  if (Result.isFailure(read)) return yield* unreadableHostRun(name, pid, run.name, read.failure);
  const info = read.success;
  if (info.type !== "File" || O.isNone(info.mtime)) return O.none();
  const mtime = info.mtime.value.getTime();
  const text = yield* Effect.option(fs.readFileString(file));
  const record = O.flatMap(text, recordFromText);
  const status = yield* statusOfRecordedRun(pid, record, run.record.namespace);
  const now = yield* Clock.currentTimeMillis;
  if (name !== run.name && hasEnded({ status, age: now - mtime, text })) {
    yield* Effect.ignore(fs.remove(file, { force: true }));
    return O.none();
  }
  const born = O.match(info.birthtime, { onNone: () => mtime, onSome: (date) => date.getTime() });
  return O.some({
    name,
    pid,
    status,
    light: O.exists(record, (recorded) => recorded.light),
    slot: pipe(
      record,
      O.flatMap((recorded) => recorded.slot),
      O.getOrElse(() => QualityHostRunSlot.make({ holder: name, born }))
    ),
    since: O.flatMap(record, (recorded) => recorded.since),
    identityVerified:
      ProcessIdentityStatus.is.alive(status) &&
      O.exists(record, (recorded) => O.exists(recorded.start, Str.isNonEmpty)),
  });
});

const groupHostRuns = (entries: ReadonlyArray<HostRunEntry>): ReadonlyArray<HostRunGroup> =>
  pipe(
    A.groupBy(entries, (entry) => entry.slot.holder),
    R.toEntries,
    A.map(([holder, members]) => ({
      holder,
      members,
      light: A.every(members, (entry) => entry.light),
      born: Math.min(...A.map(members, (entry) => entry.slot.born)),
    })),
    A.sortBy(
      Order.mapInput(Order.Number, (group: HostRunGroup) => group.born),
      Order.mapInput(Order.String, (group: HostRunGroup) => group.holder)
    )
  );

const scanHostRuns = Effect.fnUntraced(function* (
  run: HostRunRegistration
): Effect.fn.Return<ReadonlyArray<HostRunGroup>, PlatformError.PlatformError, FileSystem.FileSystem | Path.Path> {
  const fs = yield* FileSystem.FileSystem;
  yield* fs.makeDirectory(run.folder, { recursive: true });
  const names = yield* fs.readDirectory(run.folder);
  const entries = yield* Effect.forEach(
    names,
    (name) =>
      O.match(runPidFromName(name), {
        onNone: () => Effect.succeedNone,
        onSome: (pid) => readHostRun(run, name, pid),
      }),
    { concurrency: 1 }
  );
  return groupHostRuns(A.getSomes(entries));
});

const writeHostRun = Effect.fnUntraced(function* (
  run: HostRunRegistration,
  record: QualityHostRunRecord
): Effect.fn.Return<boolean, never, FileSystem.FileSystem> {
  const fs = yield* FileSystem.FileSystem;
  return yield* encodeRecord(record).pipe(
    Effect.flatMap((text) => fs.writeFileString(run.file, text)),
    Effect.timeout(registryDeadline),
    Effect.isSuccess
  );
});

const removeHostRun = Effect.fnUntraced(function* (
  run: HostRunRegistration
): Effect.fn.Return<void, never, FileSystem.FileSystem> {
  const fs = yield* FileSystem.FileSystem;
  yield* fs
    .remove(run.file, { force: true })
    .pipe(Effect.ignore, Effect.interruptible, Effect.timeoutOption(registryDeadline));
});

const listHostRuns = (run: HostRunRegistration) =>
  scanHostRuns(run).pipe(Effect.timeout(registryDeadline), Effect.option);

const findParentRun = Effect.fnUntraced(function* (
  run: HostRunRegistration,
  groups: ReadonlyArray<HostRunGroup>
): Effect.fn.Return<O.Option<HostRunGroup>, never, FileSystem.FileSystem | Path.Path> {
  const path = yield* Path.Path;
  const ancestors = yield* invokerAncestryPids();
  const eligible = A.filter(groups, (group) => run.record.light || !group.light);
  const isNamed = (group: HostRunGroup) => path.join(run.folder, group.holder) === Bun.env[holderEnv];
  const isAncestor = (entry: HostRunEntry) =>
    entry.pid !== process.pid && entry.pid !== initPid && HashSet.has(ancestors, entry.pid);
  return pipe(
    A.findFirst(eligible, (group) => isNamed(group) && A.some(group.members, isAlive)),
    O.orElse(() =>
      A.findFirst(eligible, (group) => A.some(group.members, (entry) => isAlive(entry) && isAncestor(entry)))
    )
  );
});

const holdsOwnRun =
  (run: HostRunRegistration) =>
  (group: HostRunGroup): boolean =>
    group.holder === run.name;

const takeHostRunCensus = Effect.fnUntraced(function* (
  run: HostRunRegistration
): Effect.fn.Return<O.Option<HostRunCensus>, never, FileSystem.FileSystem | Path.Path> {
  const listed = yield* listHostRuns(run);
  if (O.isNone(listed)) return O.none();
  const census: HostRunCensus = { groups: listed.value, parent: O.none() };
  if (A.some(listed.value, holdsOwnRun(run))) return O.some(census);
  const parent = yield* findParentRun(run, listed.value).pipe(
    Effect.timeoutOption(registryDeadline),
    Effect.map(O.flatten)
  );
  if (O.isSome(parent)) return O.some({ ...census, parent });
  const written = yield* writeHostRun(run, run.record);
  if (!written) return O.some(census);
  if (!run.record.light) yield* Effect.sleep(birthOrderSettles);
  const joined = yield* listHostRuns(run);
  return O.map(joined, (groups) => ({ ...census, groups }));
});

const exposeHolder = (file: string) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      const previous = Bun.env[holderEnv];
      Bun.env[holderEnv] = file;
      return previous;
    }),
    (previous) =>
      Effect.sync(() => {
        if (Bun.env[holderEnv] !== file) return;
        if (previous === undefined) delete Bun.env[holderEnv];
        else Bun.env[holderEnv] = previous;
      })
  );

const holdRegistration = Effect.fnUntraced(function* (
  run: HostRunRegistration
): Effect.fn.Return<void, never, FileSystem.FileSystem | Path.Path | Scope.Scope> {
  const fs = yield* FileSystem.FileSystem;
  yield* Effect.addFinalizer(() => removeHostRun(run));
  yield* Effect.gen(function* () {
    yield* Effect.sleep(Duration.millis(heartbeat));
    const stamp = yield* DateTime.nowAsDate;
    const kept = yield* Ref.get(run.kept);
    yield* fs.utimes(run.file, stamp, stamp).pipe(
      Effect.timeout(registryDeadline),
      Effect.catch(() =>
        Effect.forEach(O.toArray(kept), (record) => writeHostRun(run, record), { concurrency: 1, discard: true })
      )
    );
  }).pipe(Effect.forever, Effect.forkScoped);
});

const queuePosition = (
  groups: ReadonlyArray<HostRunGroup>,
  isPlace: (group: HostRunGroup) => boolean
): O.Option<number> =>
  A.findFirstIndex(
    A.filter(groups, (group) => !group.light),
    isPlace
  );

const registerNestedRun = Effect.fnUntraced(function* (
  run: HostRunRegistration,
  parent: HostRunGroup
): Effect.fn.Return<boolean, never, FileSystem.FileSystem> {
  const { holder, born, light, members } = parent;
  if (A.some(members, isThisProcess)) return true;
  const record = QualityHostRunRecord.make({
    ...run.record,
    light,
    slot: QualityHostRunSlot.makeOption({ holder, born }),
  });
  const written = yield* writeHostRun(run, record);
  if (written) yield* Ref.set(run.kept, O.some(record));
  else yield* removeHostRun(run);
  return written;
});

const joinParentRun = Effect.fnUntraced(function* (
  run: HostRunRegistration,
  census: HostRunCensus,
  parent: HostRunGroup,
  slots: number
): Effect.fn.Return<O.Option<QualityHostRunAdmission>, never, FileSystem.FileSystem | Path.Path | Scope.Scope> {
  const path = yield* Path.Path;
  const { holder } = parent;
  const registered = yield* registerNestedRun(run, parent);
  if (!registered)
    return QualityHostRunAdmission.makeOption({
      divisor: Math.max(unknownPeersDivisor, census.groups.length),
      admitted: false,
    });
  const listed = yield* listHostRuns(run);
  const groups = O.getOrElse(listed, A.empty<HostRunGroup>);
  const outlivedByOther = (group: HostRunGroup) =>
    group.holder === holder && A.some(group.members, (entry) => entry.name !== run.name && isAlive(entry));
  const isRegistered = (group: HostRunGroup) =>
    A.some(group.members, (entry) => entry.name === run.name || isThisProcess(entry));
  if (!A.some(groups, (group) => outlivedByOther(group) && isRegistered(group))) {
    yield* Ref.set(run.kept, O.none());
    yield* removeHostRun(run);
    return O.none();
  }
  yield* exposeHolder(path.join(run.folder, holder));
  const position = queuePosition(groups, (group) => group.holder === holder);
  const admitted = O.exists(position, (ahead) => ahead < slots);
  return QualityHostRunAdmission.makeOption({ divisor: admitted ? 1 : groups.length, admitted });
});

const settledAdmission = (input: {
  readonly ahead: O.Option<number>;
  readonly slots: number;
  readonly peers: number;
  readonly elapsed: number;
  readonly missedScans: number;
}): O.Option<QualityHostRunAdmission> => {
  if (input.slots === 0) return QualityHostRunAdmission.makeOption({ divisor: input.peers, admitted: false });
  if (O.exists(input.ahead, (ahead) => ahead < input.slots))
    return QualityHostRunAdmission.makeOption({ divisor: 1, admitted: true });
  return input.elapsed >= limit || input.missedScans >= maxMissedScans
    ? QualityHostRunAdmission.makeOption({ divisor: Math.max(unknownPeersDivisor, input.peers), admitted: false })
    : O.none();
};

const reportHostRunStart = Effect.fnUntraced(function* (reportedWait: boolean, waited: number, admitted: boolean) {
  if (!reportedWait) return;
  yield* Console.warn(
    `[quality] starting after ${Math.floor(waited / 1000)}s${admitted ? "" : " (no host slot, sharing widths)"}.`
  );
});

const wholeSeconds = (millis: number): string =>
  millis < 1000 ? "0s" : Duration.format(Duration.seconds(Math.floor(millis / 1000)));

const isPlainWord = S.is(S.String.check(S.isPattern(/^[a-z][a-z:-]*$/)));

const takesNextWord = (word: string): boolean => Str.startsWith("-")(word) && word !== "--";

const publicCommandWords = (commandLine: string, basename: (word: string) => string): string => {
  const words = Str.split(commandLine, "\0");
  const program = O.map(A.head(Str.split(commandLine, /[\0\s]/)), basename);
  const subcommands = A.filter(
    A.drop(words, 1),
    (word, index) => isPlainWord(word) && !O.exists(A.get(words, index), takesNextWord)
  );
  return Str.slice(0, holderCommandLength)(A.join(A.appendAll(O.toArray(program), subcommands), " "));
};

const describeProcess = Effect.fnUntraced(function* (
  pid: number
): Effect.fn.Return<string, never, FileSystem.FileSystem | Path.Path> {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const read = yield* Effect.all(
    { commandLine: fs.readFileString(`/proc/${pid}/cmdline`), folder: fs.readLink(`/proc/${pid}/cwd`) },
    { concurrency: 1 }
  ).pipe(Effect.timeout(registryDeadline), Effect.option);
  return O.match(read, {
    onNone: () => Str.empty,
    onSome: ({ commandLine, folder }) =>
      ` (${publicCommandWords(commandLine, path.basename)}, in ${path.basename(folder)})`,
  });
});

const describeHolder = Effect.fnUntraced(function* (
  group: HostRunGroup
): Effect.fn.Return<string, never, FileSystem.FileSystem | Path.Path> {
  const now = yield* Clock.currentTimeMillis;
  const pid = A.headNonEmpty(Str.split(group.holder, "-"));
  const verified = A.findFirst(group.members, (entry) => entry.name === group.holder && entry.identityVerified);
  const about = O.isSome(verified) ? yield* describeProcess(verified.value.pid) : Str.empty;
  const held = O.match(A.head(A.getSomes(A.map(group.members, (entry) => entry.since))), {
    onNone: () =>
      group.born === bornAheadOfAll ? "for an unknown time" : `registered ${wholeSeconds(now - group.born)} ago`,
    onSome: (since) => `for ${wholeSeconds(now - since)}`,
  });
  return `PID ${pid}${about} ${held}`;
});

const reportHostRunWait = Effect.fnUntraced(function* (
  { ahead, groups }: HostRunWait,
  slots: number,
  elapsed: number,
  waitsFor: O.Option<string>
) {
  if (O.isNone(ahead)) return 0;
  const holding = A.take(
    A.filter(groups, (group) => !group.light),
    slots
  );
  const holders = yield* Effect.forEach(holding, describeHolder, { concurrency: 1 });
  const waiting = O.match(waitsFor, { onNone: () => "waiting", onSome: (name) => `${name} is waiting` });
  yield* Console.warn(
    `[quality] ${waiting} for host slot (${ahead.value} ahead, limit ${slots}, waited ${wholeSeconds(elapsed)}); held by ${A.join(holders, "; ")}.`
  );
  return heartbeat;
});

const startHostRun = Effect.fnUntraced(function* (
  run: HostRunRegistration,
  own: O.Option<HostRunGroup>,
  admission: QualityHostRunAdmission
): Effect.fn.Return<QualityHostRunAdmission, never, FileSystem.FileSystem | Scope.Scope> {
  const slot = O.map(own, ({ holder, born }) => QualityHostRunSlot.make({ holder, born }));
  const now = yield* Clock.currentTimeMillis;
  const since = O.liftPredicate(now, () => admission.admitted);
  const started = QualityHostRunRecord.make({ ...run.record, slot, since });
  yield* Ref.set(run.kept, O.some(started));
  if (admission.admitted) yield* writeHostRun(run, started);
  yield* exposeHolder(run.file);
  return admission;
});

type HostRunWait = {
  readonly groups: ReadonlyArray<HostRunGroup>;
  readonly own: O.Option<HostRunGroup>;
  readonly ahead: O.Option<number>;
  readonly peers: number;
  readonly missedScans: number;
};

const beforeFirstScan: HostRunWait = { groups: [], own: O.none(), ahead: O.none(), peers: 1, missedScans: 0 };

const readHostRunWait = (
  run: HostRunRegistration,
  previous: HostRunWait,
  census: O.Option<HostRunCensus>
): HostRunWait => {
  const isOwn = holdsOwnRun(run);
  const groups = O.match(census, { onNone: A.empty<HostRunGroup>, onSome: (read) => read.groups });
  const ahead = queuePosition(groups, isOwn);
  return {
    groups,
    own: A.findFirst(groups, isOwn),
    ahead,
    peers: O.match(census, {
      onNone: () => previous.peers,
      onSome: () => A.filter(groups, (group) => !isOwn(group)).length + 1,
    }),
    missedScans: O.isSome(ahead) ? 0 : previous.missedScans + 1,
  };
};

const joinCensusParent = Effect.fnUntraced(function* (
  run: HostRunRegistration,
  census: O.Option<HostRunCensus>,
  slots: number
) {
  if (O.isNone(census) || O.isNone(census.value.parent)) return O.none<QualityHostRunAdmission>();
  return yield* joinParentRun(run, census.value, census.value.parent.value, slots);
});

const waitForHostSlot = Effect.fnUntraced(function* (
  run: HostRunRegistration,
  slots: number,
  waitsFor: O.Option<string>
): Effect.fn.Return<QualityHostRunAdmission, never, FileSystem.FileSystem | Path.Path | Scope.Scope> {
  const start = yield* Clock.currentTimeMillis;
  let nextReport = 0;
  let wait = beforeFirstScan;
  while (true) {
    const census = yield* takeHostRunCensus(run);
    const nested = yield* joinCensusParent(run, census, slots);
    if (O.isSome(nested)) return nested.value;
    const elapsed = (yield* Clock.currentTimeMillis) - start;
    wait = readHostRunWait(run, wait, census);
    const { own, ahead, peers, missedScans } = wait;
    const settled = settledAdmission({ ahead, slots, peers, elapsed, missedScans });
    if (O.isSome(settled)) {
      yield* reportHostRunStart(nextReport > 0, elapsed, settled.value.admitted);
      return yield* startHostRun(run, own, settled.value);
    }
    if (elapsed >= nextReport) nextReport += yield* reportHostRunWait(wait, slots, elapsed, waitsFor);
    yield* Effect.sleep(Duration.millis(Math.min(5000, limit - elapsed)));
  }
});

/**
 * Register a local run for the lifetime of the caller's scope and wait for its host slot.
 *
 * **Details**
 *
 * A budget that names both CPU counts gives the host its slots, and the oldest
 * runs hold them. A run without such a budget is light: it starts at once,
 * holds no slot and is only counted as a peer. A light parent gives its heavy
 * children no slot, so they queue for their own.
 *
 * A nested run registers under its parent's slot, which stays taken until the
 * parent and every nested run have exited. A run whose file disappears writes
 * it again, and goes on waiting if it was waiting. A nested run that cannot
 * register gets no slot, and one whose parent exits meanwhile queues for its own.
 * One whose file is deleted as it registers tries again at its next reading.
 *
 * A registered PID is probed only in the namespace that recorded it. A run
 * from another namespace, or one whose file cannot be read, counts as live. A
 * registry that cannot be used for twelve reads in a row, or an hour of
 * waiting, starts the run without a slot on shared widths.
 *
 * **Example** (Take a slot while running a check)
 *
 * ```ts
 * import { joinQualityHostRuns } from "@beep/repo-cli/test/Quality"
 * import * as Effect from "effect/Effect"
 *
 * const check = Effect.scoped(Effect.flatMap(joinQualityHostRuns("/home/ada"), Effect.log))
 * ```
 *
 * @param homeDirectory - Home directory shared by local quality and check commands.
 * @param budget - Optional fleet widths for heavy local work.
 * @param waitsFor - What needs the slot, named in the waiting line beside the runs that hold it.
 * @returns Whether the run holds a slot, and the divisor of its widths.
 * @category services
 * @since 0.0.0
 */
export const joinQualityHostRuns = Effect.fn("QualityHostRuns.join")(function* (
  homeDirectory: string,
  budget?: QualityHostBudgetFile["budget"],
  waitsFor?: string
): Effect.fn.Return<QualityHostRunAdmission, never, FileSystem.FileSystem | Path.Path | Scope.Scope> {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const folder = path.join(homeDirectory, ".cache", "beep", "host-runs");
  const nonce = yield* Random.nextIntBetween(0, 2_147_483_647);
  const name = `${process.pid}-${nonce.toString(36)}`;
  const slots =
    budget?.agent_pool_cpus === undefined ? 0 : Math.max(1, Math.floor(budget.agent_pool_cpus / budget.run_cpus));
  const namespace = yield* fs
    .readLink("/proc/self/ns/pid")
    .pipe(Effect.timeout(registryDeadline), Effect.option, Effect.map(O.filter(Str.isNonEmpty)));
  const start = yield* processStartTimeForPid(process.pid).pipe(
    Effect.timeoutOption(registryDeadline),
    Effect.map(O.flatten)
  );
  const kept = yield* Ref.make(O.none<QualityHostRunRecord>());
  const run: HostRunRegistration = {
    folder,
    name,
    file: path.join(folder, name),
    record: QualityHostRunRecord.make({ light: slots === 0, namespace, start }),
    kept,
  };
  yield* holdRegistration(run);
  return yield* waitForHostSlot(run, slots, O.fromUndefinedOr(waitsFor));
});
