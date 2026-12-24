import { MemoryFileSystem } from "@beep/memfs/MemoryFileSystem";
import { rootCommand } from "@beep/repo-cli/commands/Root";
import {
  CommandGroupHelp,
  commandGroupRoutes,
  DispatchTarget,
  dispatchRuntimeServices,
  loadDispatchTarget,
  loadQualityTasks,
  makeRootCommand,
  makeStubCommand,
  ROOT_COMMAND_DESCRIPTION,
  ROOT_COMMAND_NAME,
  resolveCommandTarget,
  resolveDispatchTarget,
  rootHelpFormatterLayer,
} from "@beep/repo-cli/test/Dispatch";
import { it } from "@beep/test-runner";
import { A, O, P } from "@beep/utils";
import { describe, expect } from "@effect/vitest";
import * as Console from "effect/Console";
import * as Command from "effect/cli/Command";
import * as Effect from "effect/Effect";
import * as HashMap from "effect/HashMap";
import * as HashSet from "effect/HashSet";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as Stdio from "effect/Stdio";
import * as Terminal from "effect/Terminal";
import * as TestConsole from "effect/testing/TestConsole";

// Rendering help reads no file and spawns nothing, so the CLI environment is hermetic.
const HelpRenderLayer = Layer.mergeAll(
  MemoryFileSystem.layer,
  Path.layer,
  Stdio.layerTest({}),
  Layer.succeed(
    Terminal.Terminal,
    Terminal.make({
      columns: Effect.succeed(80),
      rows: Effect.succeed(24),
      size: Effect.die("Help rendering must not prompt."),
      readInput: Effect.die("Help rendering must not prompt."),
      readLine: Effect.die("Help rendering must not prompt."),
      display: () => Effect.void,
    })
  ),
  Layer.succeed(
    ChildProcessSpawner.ChildProcessSpawner,
    ChildProcessSpawner.make(() => Effect.die("Help rendering must not spawn subprocesses."))
  )
);

const realGroups = A.flatMap(rootCommand.subcommands, ({ commands }) => commands);

// The fields `effect/cli` reads from a subcommand when rendering its parent's help and suggestions.
const helpFields = (command: {
  readonly name: string;
  readonly description?: string | undefined;
  readonly shortDescription?: string | undefined;
  readonly alias?: string | undefined;
  readonly unlisted?: boolean | undefined;
}) => ({
  name: command.name,
  description: command.description,
  shortDescription: command.shortDescription,
  alias: command.alias,
  unlisted: command.unlisted === true,
});

// Run a root with argv and return everything it logged, so two roots can be compared byte for byte.
const renderedOutput = Effect.fnUntraced(function* <Name extends string>(
  root: Command.Command<Name, {}, {}, never, never>,
  argv: ReadonlyArray<string>
) {
  const logLines1 = yield* TestConsole.logLines;
  const logged = A.length(logLines1);
  const errorLines2 = yield* TestConsole.errorLines;
  const errored = A.length(errorLines2);
  yield* Command.runWith(root, { version: "0.0.0" })(argv).pipe(Effect.ignore);
  const logLines3 = yield* TestConsole.logLines;
  const argument = A.drop(logLines3, logged);
  const errorLines1 = yield* TestConsole.errorLines;
  const lines = A.appendAll(argument, A.drop(errorLines1, errored));
  return A.join(A.filter(lines, P.isString), "\n");
});

const realRoot = rootCommand;

const GLOBAL_FLAG_NAMES = ["--help", "--version", "--wizard", "--completions", "--log-level"];
const GLOBAL_FLAGS_POINTER = `Run '${ROOT_COMMAND_NAME} --help' for global flags`;

// Every command path below the root, depth first, each as the argv tokens that name it.
const commandPaths = (command: Command.Command.Any): ReadonlyArray<ReadonlyArray<string>> =>
  A.flatMap(command.subcommands, ({ commands }) =>
    A.flatMap(commands, (child) => A.prepend(A.map(commandPaths(child), A.prepend(child.name)), [child.name]))
  );

describe("lazy dispatch manifest", () => {
  it("registers every group of the real command tree, in root help order", () => {
    expect(A.map(commandGroupRoutes, ({ help }) => help.name)).toStrictEqual(A.map(realGroups, ({ name }) => name));
    expect(rootCommand.subcommands).toHaveLength(1);
    expect(rootCommand.name).toBe(ROOT_COMMAND_NAME);
    expect(rootCommand.description).toBe(ROOT_COMMAND_DESCRIPTION);
  });

  it("carries each group's static help fields exactly", () => {
    A.forEach(A.zip(commandGroupRoutes, realGroups), ([route, real]) => {
      expect(helpFields(route.help), `manifest help for "${real.name}" drifted`).toStrictEqual(helpFields(real));
    });
  });

  it.effect("loads the same facade command the eager root registers", () =>
    Effect.gen(function* () {
      const loaded = yield* loadDispatchTarget(DispatchTarget.cases["full-tree"].make({}));
      A.forEach(realGroups, (real) => {
        expect(
          O.exists(HashMap.get(loaded, real.name), (command) => command === real),
          `loader for "${real.name}"`
        ).toBe(true);
      });
    })
  );
});

it.layer(HelpRenderLayer, { timeout: "30 seconds" })((it) => {
  describe("lazy dispatch help rendering", () => {
    it.effect("renders root help and every group's help identically to the eager tree", () =>
      Effect.gen(function* () {
        const renderedOutput4 = yield* renderedOutput(makeRootCommand(HashMap.empty()), ["--help"]);
        const expectation = expect(renderedOutput4);
        const renderedOutput2 = yield* renderedOutput(realRoot, ["--help"]);
        expectation.toBe(renderedOutput2);
        const renderedOutput5 = yield* renderedOutput(makeRootCommand(HashMap.empty()), ["no-such-group"]);
        const expectation1 = expect(renderedOutput5);
        const renderedOutput3 = yield* renderedOutput(realRoot, ["no-such-group"]);
        expectation1.toBe(renderedOutput3);
        for (const real of realGroups) {
          const lazyRoot = makeRootCommand(HashMap.make([real.name, real]));
          const renderedOutput6 = yield* renderedOutput(lazyRoot, [real.name, "--help"]);
          const expectation2 = expect(renderedOutput6, `beep ${real.name} --help`);
          const renderedOutput7 = yield* renderedOutput(realRoot, [real.name, "--help"]);
          expectation2.toBe(renderedOutput7);
        }
      }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );

    // P61: the flag used to land on the group's help index and exit 0, a false green.
    it.effect("fails `beep lint --log-level=debug` through the lazy root and points to `bun run lint`", () =>
      Effect.gen(function* () {
        const argv = ["lint", "--log-level=debug"];
        const commands = yield* loadDispatchTarget(resolveDispatchTarget(argv));
        const failure = yield* Command.runWith(makeRootCommand(commands), { version: "0.0.0" })(argv).pipe(Effect.flip);
        expect(failure).toMatchObject({ _tag: "CliReportedExit", exitCode: 1 });
        const errors = yield* TestConsole.errorLines;
        expect(errors).toContain("Run the sweep with `bun run lint`, or one policy check:");
        const logs = yield* TestConsole.logLines;
        expect(logs).toEqual([]);
      }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );
  });
});

// AC5 (gate-output-switch-on): under the formatter `bin-main` builds, only the root lists the built-in
// global flags; every other command in the tree prints one pointer line to it instead.
it.layer(Layer.provideMerge(rootHelpFormatterLayer, HelpRenderLayer), { timeout: "60 seconds" })((it) => {
  describe("repo CLI help formatter", () => {
    it.effect("lists global flags on root help only, with one pointer line on every other command", () =>
      Effect.gen(function* () {
        const rootHelp = yield* renderedOutput(realRoot, ["--help"]);
        A.forEach(GLOBAL_FLAG_NAMES, (flag) => expect(rootHelp, `root help lists ${flag}`).toContain(flag));
        expect(rootHelp).not.toContain(GLOBAL_FLAGS_POINTER);
        const paths = commandPaths(realRoot);
        expect(A.length(paths)).toBeGreaterThan(A.length(realGroups));
        for (const path of paths) {
          const help = yield* renderedOutput(realRoot, A.append(path, "--help"));
          const label = `beep-cli ${A.join(path, " ")} --help`;
          expect(help, label).toContain(GLOBAL_FLAGS_POINTER);
          A.forEach(["--wizard", "--completions", "--log-level"], (flag) => expect(help, label).not.toContain(flag));
        }
      }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
    );
  });
});

describe("help-only stub commands", () => {
  it("carries every optional help field a group may set", () => {
    const stub = makeStubCommand(
      CommandGroupHelp.make({
        name: "example",
        description: "Example group",
        shortDescription: "Example",
        alias: "ex",
        unlisted: true,
      })
    );
    expect(helpFields(stub)).toStrictEqual({
      name: "example",
      description: "Example group",
      shortDescription: "Example",
      alias: "ex",
      unlisted: true,
    });
    expect(helpFields(makeStubCommand(CommandGroupHelp.make({ name: "bare" })))).toStrictEqual({
      name: "bare",
      description: undefined,
      shortDescription: undefined,
      alias: undefined,
      unlisted: false,
    });
  });

  it.effect("loads the quality-task parser and runner on demand", () =>
    Effect.gen(function* () {
      const tasks = yield* Effect.promise(loadQualityTasks);
      expect(P.isFunction(tasks.parseQualityTaskInvocation)).toBe(true);
      expect(P.isFunction(tasks.runQualityTask)).toBe(true);
    })
  );
});

describe("argv-first dispatch target", () => {
  const group = (name: string) => DispatchTarget.cases.group.make({ name });
  const root = DispatchTarget.cases.root.make({});
  const fullTree = DispatchTarget.cases["full-tree"].make({});
  const qualityTask = DispatchTarget.cases["quality-task"].make({});

  it("names the first positional group after root flags and their values", () => {
    expect(resolveCommandTarget(["yeet", "--help"])).toStrictEqual(group("yeet"));
    expect(resolveCommandTarget(["--log-level", "debug", "lint", "laws", "--help"])).toStrictEqual(group("lint"));
    expect(resolveCommandTarget(["--log-level=debug", "docs"])).toStrictEqual(group("docs"));
    expect(resolveCommandTarget(["-h", "ci"])).toStrictEqual(group("ci"));
  });

  it("renders the root alone when no known group is named", () => {
    expect(resolveCommandTarget([])).toStrictEqual(root);
    expect(resolveCommandTarget(["--help"])).toStrictEqual(root);
    expect(resolveCommandTarget(["--version"])).toStrictEqual(root);
    expect(resolveCommandTarget(["no-such-group"])).toStrictEqual(root);
    expect(resolveCommandTarget(["--", "yeet"])).toStrictEqual(root);
  });

  it("loads the full tree for flags that walk every group", () => {
    expect(resolveCommandTarget(["--completions", "zsh"])).toStrictEqual(fullTree);
    expect(resolveCommandTarget(["--completions=bash"])).toStrictEqual(fullTree);
    expect(resolveCommandTarget(["--wizard"])).toStrictEqual(fullTree);
  });

  it("routes root quality tasks before groups, except lint policy subcommands and root flags", () => {
    expect(resolveDispatchTarget(["build"])).toStrictEqual(qualityTask);
    expect(resolveDispatchTarget(["lint", "--fix"])).toStrictEqual(qualityTask);
    expect(resolveDispatchTarget(["lint", "laws"])).toStrictEqual(group("lint"));
    // A root flag sends bare `lint` to the group, whose handler exits 1 with a pointer to `bun run lint`.
    expect(resolveDispatchTarget(["lint", "--log-level=debug"])).toStrictEqual(group("lint"));
    expect(resolveDispatchTarget(["--log-level", "debug", "lint"])).toStrictEqual(group("lint"));
    expect(resolveDispatchTarget(["check", "--help"])).toStrictEqual(root);
    expect(resolveDispatchTarget(["ci", "run"])).toStrictEqual(group("ci"));
  });

  it("hands a lint word that names no subcommand to the lint group instead of the repo-wide sweep", () => {
    expect(resolveDispatchTarget(["lint", "instrumentation-catalog"])).toStrictEqual(group("lint"));
    expect(resolveDispatchTarget(["lint", "--filter=@beep/toml"])).toStrictEqual(qualityTask);
    expect(resolveDispatchTarget(["lint"])).toStrictEqual(qualityTask);
  });

  it("builds only the runtime services the dispatched group declares", () => {
    expect(HashSet.size(dispatchRuntimeServices(root))).toBe(0);
    expect(HashSet.size(dispatchRuntimeServices(qualityTask))).toBe(0);
    expect(A.fromIterable(dispatchRuntimeServices(group("ci")))).toStrictEqual(["fs-utils"]);
    expect(HashSet.size(dispatchRuntimeServices(fullTree))).toBe(3);
  });
});
