import { scanAudience, tallyAudience } from "@beep/cli-kit/internal/scanAudience";
import { AudienceKind } from "@beep/runtime-env/Audience";
import { MemoryFileSystem } from "@beep/test-runner/MemoryFileSystem";
import { assert, it } from "@effect/vitest";
import * as A from "effect/Array";
import * as Console from "effect/Console";
import * as Argument from "effect/cli/Argument";
import * as Command from "effect/cli/Command";
import * as Flag from "effect/cli/Flag";
import * as Effect from "effect/Effect";
import { identity } from "effect/Function";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import * as Stdio from "effect/Stdio";
import * as Terminal from "effect/Terminal";
import type { AudienceFlagValues } from "@beep/cli-kit/internal/scanAudience";

const Json = S.fromJsonString(S.Unknown);

const audienceFlags = {
  audience: Flag.Literals("audience", AudienceKind.literals).pipe(Flag.atLeast(0)),
  human: Flag.Boolean("human").pipe(Flag.atLeast(0)),
  agent: Flag.Boolean("agent").pipe(Flag.atLeast(0)),
  ci: Flag.Boolean("ci").pipe(Flag.atLeast(0)),
};

const parsedBy = Effect.fn("parsedBy")(function* (argv: ReadonlyArray<string>) {
  let seen: AudienceFlagValues.Encoded | undefined;
  const sub = Command.make("init", { rest: Argument.String("rest").pipe(Argument.atLeast(0)) }, () => Effect.void);
  const root = Command.make("tool").pipe(
    Command.withSharedFlags(audienceFlags),
    Command.withSubcommands([sub]),
    Command.provideEffectDiscard((input) =>
      Effect.sync(() => {
        seen = input;
      })
    )
  );
  yield* Command.runWith(root, { version: "1" })(argv).pipe(
    Effect.ignore,
    Effect.provideService(Console.Console, { ...console, log: () => undefined, error: () => undefined })
  );
  return seen;
});

const accepted: ReadonlyArray<ReadonlyArray<string>> = [
  ["init"],
  ["--agent", "init"],
  ["init", "--agent"],
  ["init", "x", "--ci"],
  ["--human", "init"],
  ["--agent=true", "init"],
  ["--agent=yes", "init"],
  ["--agent=on", "init"],
  ["--agent=1", "init"],
  ["--agent=y", "init"],
  ["--agent=false", "init"],
  ["--agent=no", "init"],
  ["--agent=off", "init"],
  ["--agent=0", "init"],
  ["--agent=n", "init"],
  ["--no-agent", "init"],
  ["--agent", "true", "init"],
  ["--agent", "false", "init"],
  ["--agent", "yes", "init"],
  ["--agent", "--agent", "init"],
  ["--agent", "--ci", "init"],
  ["--agent", "--no-agent", "init"],
  ["--agent=false", "--ci", "init"],
  ["--audience", "ci", "init"],
  ["--audience=agent", "init"],
  ["--audience", "ci", "--audience", "ci", "init"],
  ["--agent", "--audience", "agent", "init"],
  ["init", "--", "--agent"],
  ["--ci", "init", "--", "--agent", "--audience", "agent"],
];

const rejected: ReadonlyArray<readonly [ReadonlyArray<string>, ReadonlyArray<string>]> = [
  [["--audience", "bogus", "init"], []],
  [["--audience", "--agent", "init"], ["agent"]],
  [["init", "--audience"], []],
  [["--agent=TRUE", "init"], []],
  [["--profile", "x", "init"], []],
  [["--AGENT", "init"], []],
];

const parserServices = Layer.mergeAll(
  MemoryFileSystem.layer,
  Path.layer,
  Stdio.layerTest({}),
  Layer.succeed(
    Terminal.Terminal,
    Terminal.make({
      columns: Effect.succeed(80),
      rows: Effect.succeed(24),
      size: Effect.die("unused"),
      readInput: Effect.die("unused"),
      readLine: Effect.die("unused"),
      display: () => Effect.void,
    })
  ),
  Layer.succeed(
    ChildProcessSpawner.ChildProcessSpawner,
    ChildProcessSpawner.make(() => Effect.die("unused"))
  )
);
it.layer(parserServices, { timeout: "30 seconds" })(
  "scanAudience, mirroring core's lexer by hand, agrees with core's real parser on edge argvs",
  (it) => {
    for (const argv of accepted) {
      it.effect(A.join(argv, " ") || "(no arguments)", () =>
        Effect.gen(function* () {
          const parsed = yield* parsedBy(argv);
          assert.isDefined(
            parsed,
            `every argv here is one core parses, so this is a finding: core rejected ${Result.getOrThrow(S.encodeUnknownResult(Json)(argv))}`
          );
          if (parsed === undefined) return;
          assert.deepStrictEqual(
            scanAudience(argv),
            tallyAudience(parsed),
            `core's lexer or boolean spellings drifted from the scan: ${Result.getOrThrow(S.encodeUnknownResult(Json)(parsed))}`
          );
        })
      );
    }

    for (const [argv, counted] of rejected) {
      it.effect(
        `core rejects ${A.join(argv, " ")}; the scan counts only ${Result.getOrThrowWith(S.encodeUnknownResult(Json)(counted), identity)}`,
        () =>
          Effect.gen(function* () {
            const parsedBy1 = yield* parsedBy(argv);
            assert.isUndefined(parsedBy1, "core should have refused this argv");
            assert.deepStrictEqual(scanAudience(argv).given, counted);
          })
      );
    }
  }
);
