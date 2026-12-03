/**
 * Per-user host registry shared by local quality and check commands.
 *
 * @packageDocumentation
 * @since 0.0.0
 */

import * as A from "effect/Array";
import * as Clock from "effect/Clock";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { flow } from "effect/Function";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as Random from "effect/Random";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import type * as Scope from "effect/Scope";

const registryDeadline = Duration.seconds(2);
const onlyRun = (): number => 1;
const runLifetimeMillis = Duration.toMillis(Duration.hours(2));
const decodeRunPid = S.decodeUnknownOption(
  S.NumberFromString.check(S.isInt(), S.isBetween({ minimum: 1, maximum: 2_147_483_647 }))
);
const runPidFromName = flow(Str.match(/^([0-9]+)(?:-|$)/u), O.flatMap(A.get(1)), O.flatMap(decodeRunPid));

const probeRunPid = (pid: number): Effect.Effect<boolean> =>
  Effect.isSuccess(Effect.try({ try: () => process.kill(pid, 0), catch: () => pid }));

/**
 * Register a local run for the lifetime of the caller's scope and take a census of its peers.
 *
 * **Details**
 *
 * A run counts while its PID answers signal zero and the registration is under
 * two hours old. The census removes expired registrations and falls back to
 * one run when the registry is unavailable or takes longer than two seconds;
 * the removal at scope close has the same deadline.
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
 * @returns The count at registration time, including this run.
 * @category services
 * @since 0.0.0
 */
export const joinQualityHostRuns = Effect.fn("QualityHostRuns.join")(function* (
  homeDirectory: string
): Effect.fn.Return<number, never, FileSystem.FileSystem | Path.Path | Scope.Scope> {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const folder = path.join(homeDirectory, ".cache", "beep", "host-runs");
  const nonce = yield* Random.nextIntBetween(0, 2_147_483_647);
  const own = path.join(folder, `${process.pid}-${nonce.toString(36)}`);
  const remove = (file: string) => Effect.ignore(fs.remove(file, { force: true }));
  yield* Effect.addFinalizer(() => Effect.interruptible(remove(own)).pipe(Effect.timeoutOption(registryDeadline)));
  const register = fs
    .makeDirectory(folder, { recursive: true })
    .pipe(Effect.andThen(fs.writeFileString(own, "", { flag: "wx" })));

  return yield* register.pipe(
    Effect.andThen(fs.readDirectory(folder)),
    Effect.flatMap(
      Effect.fnUntraced(function* (names) {
        const now = yield* Clock.currentTimeMillis;
        const countRun = Effect.fnUntraced(function* (name: string) {
          const file = path.join(folder, name);
          const pid = runPidFromName(name);
          const info = yield* Effect.option(fs.stat(file));
          const youngFile = O.exists(
            info,
            (stat) => stat.type === "File" && O.exists(stat.mtime, (time) => now - time.getTime() < runLifetimeMillis)
          );
          const active = youngFile && O.isSome(pid) && (yield* probeRunPid(pid.value));
          if (!active) yield* remove(file);
          return active;
        });
        const active = yield* Effect.filter(names, countRun);
        return O.some(Math.max(1, active.length));
      })
    ),
    Effect.timeoutOption(registryDeadline),
    Effect.map(O.flatten),
    Effect.orElseSucceed(O.none<number>),
    Effect.map(O.getOrElse(onlyRun))
  );
});
