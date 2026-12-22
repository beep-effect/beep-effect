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
import * as S from "effect/Schema";
import * as Str from "effect/String";
import { invokerAncestryPids } from "../../internal/repo-run/ProcessAttachment.ts";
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

/**
 * Register a local run for the lifetime of the caller's scope and take a census of its peers.
 *
 * **Details**
 *
 * Live holders pass their registration to children. A budgeted run waits for
 * its turn before other admission and uses full widths unless the hour expires.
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
  const remove = (file: string) => Effect.ignore(fs.remove(file, { force: true }));
  const slots =
    budget?.agent_pool_cpus === undefined ? 0 : Math.max(1, Math.floor(budget.agent_pool_cpus / budget.run_cpus));
  const scan = Effect.fnUntraced(function* () {
    const names = yield* fs.readDirectory(folder);
    const now = yield* Clock.currentTimeMillis;
    const entries = yield* Effect.forEach(
      names,
      Effect.fnUntraced(function* (name) {
        const pid = runPidFromName(name);
        if (O.isNone(pid)) return O.none();
        const file = path.join(folder, name);
        const info = yield* Effect.option(fs.stat(file));
        if (O.isNone(info) || info.value.type !== "File" || O.isNone(info.value.mtime)) return O.none();
        const mtime = info.value.mtime.value.getTime();
        if (now - mtime >= runLifetimeMillis || (yield* probeRunGone(pid.value))) {
          yield* remove(file);
          return O.none();
        }
        const born = O.match(info.value.birthtime, { onNone: () => mtime, onSome: (date) => date.getTime() });
        return O.some({ file, pid: pid.value, born });
      }),
      { concurrency: 1 }
    );
    const live = A.getSomes(entries);
    type Entry = (typeof live)[number];
    return A.sortBy<typeof live>(
      Order.mapInput(Order.Number, (entry: Entry) => entry.born),
      Order.mapInput(Order.String, (entry: Entry) => entry.file)
    )(live);
  });
  const initial = yield* fs
    .makeDirectory(folder, { recursive: true })
    .pipe(Effect.andThen(scan()), Effect.timeout(registryDeadline), Effect.option);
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
  const expose = (file: string) =>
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
  if (O.isSome(inherited)) {
    yield* expose(inherited.value[0].file);
    return inherited.value[1] < slots ? 1 : initial.value.length;
  }
  const created = yield* Effect.acquireRelease(
    fs
      .writeFileString(own, "", { flag: "wx" })
      .pipe(Effect.interruptible, Effect.timeout(registryDeadline), Effect.option),
    (result) =>
      O.isSome(result) ? Effect.interruptible(remove(own)).pipe(Effect.timeoutOption(registryDeadline)) : Effect.void
  );
  if (O.isNone(created)) return 1;
  yield* Effect.gen(function* () {
    yield* Effect.sleep(Duration.millis(heartbeat));
    const stamp = yield* DateTime.nowAsDate;
    yield* fs.utimes(own, stamp, stamp).pipe(Effect.timeout(registryDeadline), Effect.ignore);
  }).pipe(Effect.forever, Effect.forkScoped);
  const start = yield* Clock.currentTimeMillis;
  let nextReport = 0;
  let divisor = 1;
  let missedScans = 0;
  let peers = initial.value.length + 1;
  while (true) {
    const live = yield* scan().pipe(Effect.timeout(registryDeadline), Effect.option);
    const elapsed = (yield* Clock.currentTimeMillis) - start;
    const ahead = O.flatMap(
      live,
      A.findFirstIndex((entry) => entry.file === own)
    );
    if (O.isNone(live)) {
      missedScans += 1;
      if (slots === 0 || elapsed >= limit || missedScans >= maxMissedScans) {
        divisor = peers;
        break;
      }
      yield* Effect.sleep(Duration.millis(Math.min(5000, limit - elapsed)));
      continue;
    }
    missedScans = 0;
    peers = Math.max(1, live.value.length);
    if (O.isNone(ahead)) {
      divisor = peers + 1;
      break;
    }
    if (ahead.value < slots) break;
    if (slots === 0 || elapsed >= limit) {
      divisor = live.value.length;
      break;
    }
    if (elapsed >= nextReport) {
      yield* Console.warn(
        `[quality] waiting for host slot (${ahead.value} ahead, limit ${slots}, waited ${Math.floor(elapsed / 1000)}s).`
      );
      nextReport += heartbeat;
    }
    yield* Effect.sleep(Duration.millis(Math.min(5000, limit - elapsed)));
  }
  if (nextReport > 0) {
    const waited = (yield* Clock.currentTimeMillis) - start;
    yield* Console.warn(
      `[quality] starting after ${Math.floor(waited / 1000)}s${divisor > 1 ? " (no host slot, sharing widths)" : ""}.`
    );
  }
  yield* expose(own);
  return divisor;
});
