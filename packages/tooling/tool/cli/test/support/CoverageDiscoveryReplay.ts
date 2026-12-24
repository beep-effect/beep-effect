import { ScriptedSpawner } from "@beep/commands/ScriptedSpawner";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as MutableHashMap from "effect/MutableHashMap";
import * as O from "effect/Option";
import * as Order from "effect/Order";
import * as Path from "effect/Path";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as S from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";
import { NodeTestLayer } from "./CommandTest.ts";
import { commandArgs } from "./commandArgs.ts";
import { provideSpawner } from "./ScriptedProcess.ts";

const DISCOVERY_ENTRY_POINT = "runCoverageConfigRuntimeDiscovery";
const ZERO_WITNESS_VARIABLE = "BEEP_COVERAGE_V8_ZERO_WITNESS";
const PACKAGE_ROOT_TOKEN = "<package-root>";
const SCRATCH_DIRECTORIES = ["coverage", "node_modules"];

const encodeRun = S.encodeEffect(S.fromJsonString(S.Unknown));

const isInput = (entry: string): boolean =>
  !A.some(SCRATCH_DIRECTORIES, (directory) => entry === directory || Str.startsWith(`${directory}/`)(entry));

const completedProcess = (
  command: ChildProcess.StandardCommand,
  completion: { readonly stdout: string; readonly exit: number }
) =>
  Effect.flatMap(ChildProcessSpawner.ChildProcessSpawner, (scripted) => scripted.spawn(command)).pipe(
    provideSpawner(ScriptedSpawner.make(() => completion))
  );

// decision: cli-tests-share-immutable-fixtures
const replayedCoverageDiscovery = Layer.effect(
  ChildProcessSpawner.ChildProcessSpawner,
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const native = yield* ChildProcessSpawner.ChildProcessSpawner;
    const censuses = MutableHashMap.empty<string, string>();

    const packageInputs = Effect.fnUntraced(function* (packageRoot: string, sourceTextMatters: boolean) {
      const entries = yield* fs.readDirectory(packageRoot, { recursive: true });
      return yield* Effect.forEach(
        A.sort(A.filter(entries, isInput), Order.String),
        Effect.fnUntraced(function* (entry) {
          const file = path.join(packageRoot, entry);
          const { type } = yield* fs.stat(file);
          if (type !== "File" || (!sourceTextMatters && Str.startsWith("src/")(entry))) return [entry, type];
          const text = yield* fs.readFileString(file);
          return [entry, type, text];
        }),
        { concurrency: 1 }
      );
    });

    const discover = Effect.fnUntraced(function* (command: ChildProcess.StandardCommand, packageRoot: string) {
      const args = commandArgs(command);
      const environment: NonNullable<ChildProcess.CommandOptions["env"]> = { ...Bun.env, ...command.options.env };
      const inputs = yield* packageInputs(packageRoot, environment[ZERO_WITNESS_VARIABLE] !== undefined);
      const run = yield* Effect.orDie(encodeRun({ command: command.command, args, environment, inputs }));
      const recorded = MutableHashMap.get(censuses, run);
      if (O.isSome(recorded)) {
        const stdout = Str.replaceAll(PACKAGE_ROOT_TOKEN, packageRoot)(recorded.value);
        return yield* completedProcess(command, { stdout, exit: 0 });
      }
      const [stdout, exit] = yield* Effect.scoped(
        Effect.flatMap(native.spawn(command), (handle) =>
          Effect.all([handle.stdout.pipe(Stream.decodeText, Stream.mkString), handle.exitCode], {
            concurrency: "unbounded",
          })
        )
      );
      if (exit === 0) {
        MutableHashMap.set(censuses, run, Str.replaceAll(packageRoot, PACKAGE_ROOT_TOKEN)(stdout));
      }
      return yield* completedProcess(command, { stdout, exit });
    });

    // biome-ignore lint/plugin/no-unrecorded-spawner-double: Own double: decorates the real spawner and replays only exact repeats of a real discovery run
    return ChildProcessSpawner.make((command) =>
      ChildProcess.isStandardCommand(command) &&
      command.options.cwd !== undefined &&
      A.some(commandArgs(command), Str.includes(DISCOVERY_ENTRY_POINT))
        ? discover(command, command.options.cwd)
        : native.spawn(command)
    );
  })
);

export const CoverageDiscoveryReplayLayer = Layer.provideMerge(replayedCoverageDiscovery, NodeTestLayer);
