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
import { flow } from "effect/Function";
import * as HashSet from "effect/HashSet";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import * as Random from "effect/Random";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { invokerAncestryPids } from "../../internal/repo-run/ProcessAttachment.ts";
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
const heartbeat = Duration.toMillis(Duration.minutes(5));
const limit = Duration.toMillis(Duration.hours(1));
const registryDeadline = Duration.seconds(2);
const runLifetimeMillis = Duration.toMillis(Duration.hours(2));
const decodeRunPid = S.decodeUnknownOption(
  S.NumberFromString.check(S.isInt(), S.isBetween({ minimum: 1, maximum: 2_147_483_647 }))
);
const runPidFromName = flow(Str.match(/^([0-9]+)(?:-|$)/u), O.flatMap(A.get(1)), O.flatMap(decodeRunPid));

const decodeProbeFailure = S.decodeUnknownOption(S.Struct({ code: S.String }));
const processIsGone = flow(
  decodeProbeFailure,
  O.exists((failure) => failure.code === "ESRCH")
);

const probeRunGone = (pid: number): Effect.Effect<boolean> =>
  Effect.match(Effect.try({ try: () => process.kill(pid, 0), catch: processIsGone }), {
    onFailure: (gone) => gone,
    onSuccess: () => false,
  });

type HostRunEntry = { readonly file: string; readonly pid: number; readonly born: number };

const unreadableHostRun = Effect.fnUntraced(function* (
  file: string,
  pid: number,
  own: string,
  error: PlatformError.PlatformError
): Effect.fn.Return<O.Option<HostRunEntry>, PlatformError.PlatformError> {
  if (error.reason._tag === "NotFound") return O.none();
  if (file === own) return yield* Effect.fail(error);
  return (yield* probeRunGone(pid)) ? O.none() : O.some({ file, pid, born: bornAheadOfAll });
});

const readHostRun = Effect.fnUntraced(function* (
  file: string,
  pid: number,
  own: string
): Effect.fn.Return<O.Option<HostRunEntry>, PlatformError.PlatformError, FileSystem.FileSystem> {
  const fs = yield* FileSystem.FileSystem;
  const read = yield* Effect.result(fs.stat(file));
  if (Result.isFailure(read)) return yield* unreadableHostRun(file, pid, own, read.failure);
  const info = read.success;
  if (info.type !== "File" || O.isNone(info.mtime)) return O.none();
  const mtime = info.mtime.value.getTime();
  const now = yield* Clock.currentTimeMillis;
  if (now - mtime >= runLifetimeMillis || (yield* probeRunGone(pid))) {
    yield* Effect.ignore(fs.remove(file, { force: true }));
    return O.none();
  }
  const born = O.match(info.birthtime, { onNone: () => mtime, onSome: (date) => date.getTime() });
  return O.some({ file, pid, born });
});

const scanHostRuns = Effect.fnUntraced(function* (
  folder: string,
  own: string
): Effect.fn.Return<ReadonlyArray<HostRunEntry>, PlatformError.PlatformError, FileSystem.FileSystem | Path.Path> {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const names = yield* fs.readDirectory(folder);
  const entries = yield* Effect.forEach(
    names,
    (name) =>
      O.match(runPidFromName(name), {
        onNone: () => Effect.succeedNone,
        onSome: (pid) => readHostRun(path.join(folder, name), pid, own),
      }),
    { concurrency: 1 }
  );
  return A.sortBy<ReadonlyArray<HostRunEntry>>(
    Order.mapInput(Order.Number, (entry: HostRunEntry) => entry.born),
    Order.mapInput(Order.String, (entry: HostRunEntry) => entry.file)
  )(A.getSomes(entries));
});

const exposeHolder = (file: string, previous: string | undefined) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      Bun.env[holderEnv] = file;
    }),
    () =>
      Effect.sync(() => {
        if (Bun.env[holderEnv] !== file) return;
        if (previous === undefined) delete Bun.env[holderEnv];
        else Bun.env[holderEnv] = previous;
      })
  );

const settledDivisor = (input: {
  readonly live: O.Option<ReadonlyArray<HostRunEntry>>;
  readonly ahead: O.Option<number>;
  readonly slots: number;
  readonly peers: number;
  readonly missedScans: number;
  readonly timedOut: boolean;
}): O.Option<number> => {
  const stopsWaiting = input.slots === 0 || input.timedOut;
  if (O.isNone(input.live)) return stopsWaiting || input.missedScans >= maxMissedScans ? O.some(input.peers) : O.none();
  return O.match(input.ahead, {
    onNone: () => O.some(input.peers + 1),
    onSome: (ahead) => {
      if (ahead < input.slots) return O.some(1);
      return stopsWaiting ? O.some(input.peers) : O.none();
    },
  });
};

const reportHostRunStart = (waited: number, divisor: number) =>
  Console.warn(
    `[quality] starting after ${Math.floor(waited / 1000)}s${divisor > 1 ? " (no host slot, sharing widths)" : ""}.`
  );

const reportHostRunWait = Effect.fnUntraced(function* (ahead: O.Option<number>, slots: number, elapsed: number) {
  if (O.isNone(ahead)) return 0;
  yield* Console.warn(
    `[quality] waiting for host slot (${ahead.value} ahead, limit ${slots}, waited ${Math.floor(elapsed / 1000)}s).`
  );
  return heartbeat;
});

const waitForHostSlot = Effect.fnUntraced(function* (
  folder: string,
  own: string,
  slots: number,
  initialPeers: number
): Effect.fn.Return<number, never, FileSystem.FileSystem | Path.Path> {
  const start = yield* Clock.currentTimeMillis;
  let nextReport = 0;
  let missedScans = 0;
  let peers = initialPeers;
  let settled = O.none<number>();
  while (O.isNone(settled)) {
    const live = yield* scanHostRuns(folder, own).pipe(Effect.timeout(registryDeadline), Effect.option);
    const elapsed = (yield* Clock.currentTimeMillis) - start;
    const ahead = O.flatMap(
      live,
      A.findFirstIndex((entry) => entry.file === own)
    );
    missedScans = O.match(live, { onNone: () => missedScans + 1, onSome: () => 0 });
    peers = O.match(live, { onNone: () => peers, onSome: (entries) => Math.max(1, entries.length) });
    settled = settledDivisor({ live, ahead, slots, peers, missedScans, timedOut: elapsed >= limit });
    if (O.isSome(settled)) break;
    if (elapsed >= nextReport) nextReport += yield* reportHostRunWait(ahead, slots, elapsed);
    yield* Effect.sleep(Duration.millis(Math.min(5000, limit - elapsed)));
  }
  const divisor = O.getOrElse(settled, () => peers);
  if (nextReport > 0) yield* reportHostRunStart((yield* Clock.currentTimeMillis) - start, divisor);
  return divisor;
});

/**
 * Register a local run for the lifetime of the caller's scope and take a census of its peers.
 *
 * **Details**
 *
 * Live holders pass their registration to children. A budgeted run waits for
 * its turn before other admission and uses full widths unless the hour expires.
 * A live peer whose file cannot be read may hold a slot, so it counts ahead of
 * every other. A run that cannot read its own file retries the whole read.
 *
 * **Example** (Count peers while running a check)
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
 * @returns The width divisor, one for an admitted run.
 * @category services
 * @since 0.0.0
 */
export const joinQualityHostRuns = Effect.fn("QualityHostRuns.join")(function* (
  homeDirectory: string,
  budget?: QualityHostBudgetFile["budget"]
): Effect.fn.Return<number, never, FileSystem.FileSystem | Path.Path | Scope.Scope> {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const folder = path.join(homeDirectory, ".cache", "beep", "host-runs");
  const nonce = yield* Random.nextIntBetween(0, 2_147_483_647);
  const own = path.join(folder, `${process.pid}-${nonce.toString(36)}`);
  const slots =
    budget?.agent_pool_cpus === undefined ? 0 : Math.max(1, Math.floor(budget.agent_pool_cpus / budget.run_cpus));
  const initial = yield* fs
    .makeDirectory(folder, { recursive: true })
    .pipe(Effect.andThen(scanHostRuns(folder, own)), Effect.timeout(registryDeadline), Effect.option);
  if (O.isNone(initial)) return 1;
  const ancestors = yield* invokerAncestryPids().pipe(
    Effect.timeoutOption(registryDeadline),
    Effect.map(O.getOrElse(HashSet.empty<number>))
  );
  const previous = Bun.env[holderEnv];
  const inherited = A.findFirstWithIndex(initial.value, (entry) => entry.file === previous).pipe(
    O.orElse(() =>
      A.findFirstWithIndex(initial.value, (entry) => entry.pid !== process.pid && HashSet.has(ancestors, entry.pid))
    )
  );
  if (O.isSome(inherited)) {
    yield* exposeHolder(inherited.value[0].file, previous);
    return inherited.value[1] < slots ? 1 : initial.value.length;
  }
  const created = yield* Effect.acquireRelease(
    fs
      .writeFileString(own, "", { flag: "wx" })
      .pipe(Effect.interruptible, Effect.timeout(registryDeadline), Effect.option),
    (result) =>
      O.isSome(result)
        ? Effect.interruptible(Effect.ignore(fs.remove(own, { force: true }))).pipe(
            Effect.timeoutOption(registryDeadline)
          )
        : Effect.void
  );
  if (O.isNone(created)) return 1;
  yield* Effect.gen(function* () {
    yield* Effect.sleep(Duration.millis(heartbeat));
    const stamp = yield* DateTime.nowAsDate;
    yield* fs.utimes(own, stamp, stamp).pipe(Effect.timeout(registryDeadline), Effect.ignore);
  }).pipe(Effect.forever, Effect.forkScoped);
  const divisor = yield* waitForHostSlot(folder, own, slots, initial.value.length + 1);
  yield* exposeHolder(own, previous);
  return divisor;
});
