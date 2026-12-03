import * as NodeURL from "node:url";
import { fcRuns } from "@beep/fc-runs";
import { Git } from "@beep/git/Git";
import {
  AgentEffectivenessEvalLaneReport,
  AgentEffectivenessEvalScoreBreakdown,
  AgentEffectivenessEvalScoreReport,
  AgentEffectivenessEvalScorerError,
  aggregateLawFraction,
  buildAgentEffectivenessEvalScoreReport,
  CompletionResult,
  encodeAgentEffectivenessEvalScoreReportJson,
  evalConfigurationId,
  evaluateLaw,
  evaluateSkillOptCompletion,
  LawComponentScores,
  LawEvaluation,
  lawComponentScore,
  RunAgentEffectivenessEvalScoreCommandOptions,
  readSourceSnapshots,
  runAgentEffectivenessEvalScoreCommand,
  SkillOptTaskManifest,
} from "@beep/repo-cli/test/AgentEffectiveness";
import { findRepoRoot } from "@beep/repo-utils";
import { it } from "@beep/test-runner";
import { A, currentHostPlatform, HostProcessPlatform } from "@beep/utils";
import * as BunCrypto from "@effect/platform-bun/BunCrypto";
import { NodeServices } from "@effect/platform-node";
import { expect } from "@effect/vitest";
import { assertSome, assertTrue } from "@effect/vitest/utils";
import * as Arbitrary from "effect/Arbitrary";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import { flow, pipe } from "effect/Function";
import * as Layer from "effect/Layer";
import * as Match from "effect/Match";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as PlatformError from "effect/PlatformError";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as Ref from "effect/Ref";
import * as Result from "effect/Result";
import * as S from "effect/Schema";
import * as Sink from "effect/Sink";
import * as Stream from "effect/Stream";
import * as Str from "effect/String";
import { commandArgs } from "./support/commandArgs.ts";

const temporaryFixture = FileSystem.FileSystem.use((fs) =>
  Effect.acquireRelease(fs.makeTempDirectory(), (directory) =>
    fs.remove(directory, { force: true, recursive: true }).pipe(Effect.orDie)
  )
);

const decodeUnknownSkillOptTaskManifestJson = S.decodeUnknownEffect(S.fromJsonString(SkillOptTaskManifest));

const TestLayer = Layer.provideMerge(Git.layer, Layer.mergeAll(NodeServices.layer, BunCrypto.layer));
const UnknownJson = S.fromJsonString(S.Unknown);
const encodeJson = flow(S.encodeUnknownResult(UnknownJson), Result.getOrThrow);
const decodeUnknownJson = S.decodeUnknownEffect(UnknownJson);
const isScorerError = S.is(AgentEffectivenessEvalScorerError);
const decodeTaskManifest = S.decodeUnknownEffect(SkillOptTaskManifest);
const decodeScoreReportJson = S.decodeEffect(S.fromJsonString(AgentEffectivenessEvalScoreReport));
const encodeLaneReportJson = S.encodeEffect(S.fromJsonString(AgentEffectivenessEvalLaneReport));
const decodeLaneReportJson = S.decodeEffect(S.fromJsonString(AgentEffectivenessEvalLaneReport));
const fixtureRoot = NodeURL.fileURLToPath(
  new URL("./fixtures/agent-effectiveness/scorer-pass/fixture", import.meta.url)
);
const taskPath = NodeURL.fileURLToPath(
  new URL("./fixtures/agent-effectiveness/scorer-pass/task.json", import.meta.url)
);

const writeText = Effect.fn("AgentEffectivenessEvalScorerTest.writeText")(function* (
  filePath: string,
  content: string
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  yield* fs.makeDirectory(path.dirname(filePath), { recursive: true });
  yield* fs.writeFileString(filePath, content);
});
const makeTask = (completion: unknown) =>
  decodeTaskManifest({
    id: "scorer-test",
    ruleIds: ["SFV4-fn-schema"],
    derivedFrom: [],
    prompt: "Use a schema-first contact payload.",
    fixture: "fixture",
    entrypoint: "src/Contact.ts",
    completion,
    weights: { completion: 0.5, law: 0.5 },
  });

const textStream = (text: string) => (Str.isEmpty(text) ? Stream.empty : Stream.make(new TextEncoder().encode(text)));

const outputHandle = ({ stdout = "", stderr = "", exitCode = 0 }: LaneOutput) =>
  ChildProcessSpawner.makeHandle({
    all: Stream.empty,
    stdout: textStream(stdout),
    stderr: textStream(stderr),
    stdin: Sink.drain,
    exitCode: Effect.succeed(ChildProcessSpawner.ExitCode(exitCode)),
    exitStatus: Effect.succeed<ChildProcessSpawner.ExitStatus>({
      _tag: "Exited",
      code: ChildProcessSpawner.ExitCode(exitCode),
    }),
    getInputFd: () => Sink.drain,
    getOutputFd: () => Stream.empty,
    isRunning: Effect.succeed(false),
    kill: () => Effect.void,
    pid: ChildProcessSpawner.ProcessId(1),
    unref: Effect.succeed(Effect.void),
  });

type LaneOutput = {
  readonly stdout?: string;
  readonly stderr?: string;
  readonly exitCode?: number;
};

type LaneResponse = LaneOutput | "spawn-failure";

type LaneResponses = {
  readonly bun?: LaneResponse;
  readonly biome?: LaneResponse;
  readonly tsgo?: LaneResponse;
};

const biomeReportJson = (changed: number, unchanged: number, diagnostics: ReadonlyArray<unknown> = []) =>
  encodeJson({ summary: { changed, unchanged }, diagnostics });

const scannedFilesLine = (files: ReadonlyArray<string>) =>
  `[schema-first:scanned] ${encodeJson(A.map(files, (file) => `packages/fixture/${file}`))}`;

const commandName = (command: string): string => pipe(command, Str.split("/"), A.lastNonEmpty);

const readConfigArgument = (args: ReadonlyArray<string>): O.Option<string> =>
  pipe(
    args,
    A.findFirst(Str.startsWith("--config-path=")),
    O.map(Str.slice("--config-path=".length)),
    O.orElse(() =>
      pipe(
        A.findFirstIndex(args, (arg) => arg === "-p"),
        O.flatMap((index) => A.get(args, index + 1))
      )
    )
  );

/**
 * Spawner stand-in for the three law-lane tools: records each spawned command
 * name, snapshots the scorer-generated config a lane is pointed at, and answers
 * with a canned output or a spawn failure.
 */
const fakeLawSpawner = Effect.fn("AgentEffectivenessEvalScorerTest.fakeLawSpawner")(function* (
  spawned: Ref.Ref<ReadonlyArray<string>>,
  configs: Ref.Ref<ReadonlyArray<string>>,
  responses: LaneResponses
) {
  const fs = yield* FileSystem.FileSystem;
  // Own double: each spawn reads the scorer-generated config file it is pointed at, inside the spawn.
  // biome-ignore lint/plugin/no-unrecorded-spawner-double: Own double, reason above
  return ChildProcessSpawner.make((command) => {
    if (!ChildProcess.isStandardCommand(command)) {
      return Effect.die("unexpected piped law-lane command");
    }
    const name = commandName(command.command);
    const response: LaneResponse = Match.value(name).pipe(
      Match.when("biome", () => responses.biome ?? { stdout: biomeReportJson(0, 1) }),
      Match.when("tsgo", () => responses.tsgo ?? {}),
      Match.orElse(() => responses.bun ?? { stdout: scannedFilesLine(["src/Contact.ts"]) })
    );
    const snapshotConfig = command.pipe(
      commandArgs,
      readConfigArgument,
      O.match({
        onNone: () => Effect.void,
        onSome: (configPath) =>
          fs.readFileString(configPath).pipe(
            Effect.flatMap((text) => Ref.update(configs, A.append(text))),
            Effect.orDie
          ),
      })
    );
    return Ref.update(spawned, A.append(name)).pipe(
      Effect.andThen(snapshotConfig),
      Effect.andThen(
        response === "spawn-failure"
          ? Effect.fail(
              PlatformError.systemError({
                _tag: "NotFound",
                module: "ChildProcess",
                method: "spawn",
                description: `${name} is not installed`,
              })
            )
          : Effect.succeed(outputHandle(response))
      )
    );
  });
});

const runFakeLaw = Effect.fn("AgentEffectivenessEvalScorerTest.runFakeLaw")(function* (
  responses: LaneResponses,
  prepareRepo: (
    repoRoot: string
  ) => Effect.Effect<void, PlatformError.PlatformError, FileSystem.FileSystem | Path.Path> = writeRepoBiomeConfig,
  sourceFiles: ReadonlyArray<string> = ["src/Contact.ts"]
) {
  const spawned = yield* Ref.make<ReadonlyArray<string>>([]);
  const configs = yield* Ref.make<ReadonlyArray<string>>([]);
  const law = yield* Effect.scoped(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const fixtureDir = yield* fs.makeTempDirectoryScoped();
      const repoRoot = yield* fs.makeTempDirectoryScoped();
      yield* prepareRepo(repoRoot);
      yield* Effect.forEach(
        sourceFiles,
        (file) => writeText(path.join(fixtureDir, file), "export const contact = 1;\n"),
        { concurrency: 1 }
      );
      return { repoRoot, law: yield* evaluateLaw(fixtureDir, repoRoot, sourceFiles) };
    })
  ).pipe(
    Effect.provideServiceEffect(ChildProcessSpawner.ChildProcessSpawner, fakeLawSpawner(spawned, configs, responses))
  );
  return { ...law, commands: yield* Ref.get(spawned), configs: yield* Ref.get(configs) };
});

const writeRepoBiomeConfig = Effect.fn("AgentEffectivenessEvalScorerTest.writeRepoBiomeConfig")(function* (
  repoRoot: string
) {
  const path = yield* Path.Path;
  yield* writeText(
    path.join(repoRoot, "biome.jsonc"),
    A.join(
      [
        "{",
        "  // repo biome config stand-in",
        '  "vcs": { "enabled": true, "useIgnoreFile": true },',
        '  "plugins": ["./rules/root.grit", 7],',
        '  "files": { "includes": ["**", "!**/out"] },',
        '  "overrides": [',
        '    { "includes": ["**/src/**"], "plugins": ["./rules/src.grit"] },',
        '    { "includes": ["**/test/**"], "linter": { "enabled": false } },',
        '    "not-an-override"',
        "  ]",
        "}",
        "",
      ],
      "\n"
    )
  );
});

const laneReport = (law: LawEvaluation, lane: AgentEffectivenessEvalLaneReport["lane"]) =>
  pipe(
    law.lanes,
    A.findFirst((report) => report.lane === lane)
  );

const expectMeasured = (law: LawEvaluation) => {
  expect(A.map(law.lanes, (report) => [report.lane, report.status, report.environmentDiagnostics])).toEqual([
    ["schema-first", "measured", []],
    ["tsgo", "measured", []],
    ["biome", "measured", []],
  ]);
};

const emptyLaw = LawEvaluation.make({
  schemaFirst: [],
  tsgo: [],
  biome: [],
});

it.layer(TestLayer, { concurrent: false, timeout: "10 seconds" })("agent-effectiveness eval scorer", (it) => {
  it.effect("fingerprints injected skills outside the repository independently of score", () =>
    Effect.gen(function* () {
      const fixtureDir = yield* temporaryFixture;
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const repoRoot = yield* fs.makeTempDirectoryScoped();
      yield* writeText(path.join(repoRoot, "AGENTS.md"), "# Shared guidance\n");
      const candidate = path.join(fixtureDir, ".claude", "skills", "skillopt-target", "SKILL.md");
      const identity = () => evalConfigurationId(repoRoot, fixtureDir, O.some("opus"), O.some("medium"));
      const missing = yield* identity();
      yield* writeText(candidate, "# Candidate A\n");
      const first = yield* identity();
      expect(first).not.toBe(missing);
      const identity1 = yield* identity();
      expect(identity1).toBe(first);
      yield* writeText(candidate, "# Candidate B\n");
      const identity2 = yield* identity();
      expect(identity2).not.toBe(first);
      yield* writeText(candidate, "# Candidate A\n");
      const identity3 = yield* identity();
      expect(identity3).toBe(first);
      yield* writeText(path.join(fixtureDir, ".agents", "skills", "skillopt-target", "SKILL.md"), "# Candidate A\n");
      const bothRoots = yield* identity();
      expect(bothRoots).not.toBe(first);
      yield* writeText(path.join(fixtureDir, ".claude", "skills", "skillopt-target", "references", "notes.md"), "n\n");
      const identity4 = yield* identity();
      expect(identity4).not.toBe(bothRoots);

      // Two rollout dirs with different candidate content get different ids;
      // identical content in a different dir gets the same id.
      const otherDir = yield* fs.makeTempDirectoryScoped();
      const otherIdentity = () => evalConfigurationId(repoRoot, otherDir, O.some("opus"), O.some("medium"));
      yield* writeText(path.join(otherDir, ".claude", "skills", "skillopt-target", "SKILL.md"), "# Candidate B\n");
      const other = yield* otherIdentity();
      expect(other).not.toBe(first);
      expect(Str.startsWith("skillopt-scorer-")(other)).toBe(true);
      yield* writeText(path.join(otherDir, ".claude", "skills", "skillopt-target", "SKILL.md"), "# Candidate A\n");
      const otherIdentity5 = yield* otherIdentity();
      expect(otherIdentity5).toBe(first);
    })
  );

  it.effect("scores completion checks from exports and manifest patterns", () =>
    Effect.gen(function* () {
      const fixtureDir = yield* temporaryFixture;
      const path = yield* Path.Path;
      yield* writeText(
        path.join(fixtureDir, "src", "Contact.ts"),
        A.join(
          [
            'import * as S from "effect/Schema";',
            "",
            'export class ContactPayload extends S.Class<ContactPayload>("ContactPayload")({',
            "  email: S.String,",
            "}) {}",
            "",
          ],
          "\n"
        )
      );
      const task = yield* makeTask({
        requiredExports: ["ContactPayload"],
        requiredPatterns: ["\\bS\\.Class\\b"],
        forbiddenPatterns: ["\\binterface ContactPayload\\b"],
      });

      const completion = yield* evaluateSkillOptCompletion(task, fixtureDir);

      expect(completion.fraction).toBe(1);
      expect(completion.violations).toEqual([]);
    })
  );

  it.effect("reports failed completion checks deterministically", () =>
    Effect.gen(function* () {
      const fixtureDir = yield* temporaryFixture;
      const path = yield* Path.Path;
      yield* writeText(
        path.join(fixtureDir, "src", "Contact.ts"),
        A.join(["export interface ContactPayload {", "  email: string;", "}", ""], "\n")
      );
      const task = yield* makeTask({
        requiredExports: ["ContactPayloadModel"],
        requiredPatterns: ["\\bS\\.Class\\b"],
        forbiddenPatterns: ["\\binterface ContactPayload\\b"],
      });

      const completion = yield* evaluateSkillOptCompletion(task, fixtureDir);

      expect(completion.fraction).toBe(0);
      expect(
        pipe(
          completion.violations,
          A.map((violation) => violation.message)
        )
      ).toEqual([
        "Forbidden pattern /\\binterface ContactPayload\\b/ matched.",
        'Missing required export "ContactPayloadModel".',
        "Missing required pattern /\\bS\\.Class\\b/.",
      ]);
    })
  );

  it("maps law violations with deterministic reciprocal decay", () => {
    expect(lawComponentScore(0)).toBe(1);
    expect(lawComponentScore(1)).toBe(0.5);
    expect(lawComponentScore(2)).toBe(0.333333);
    expect(aggregateLawFraction(LawComponentScores.make({ schemaFirst: 1, tsgo: 0.5, biome: 0.25 }))).toBe(0.583333);
  });

  it.effect.prop(
    "re-encodes schema-generated score and lane reports to the same JSON",
    [Arbitrary.schema(AgentEffectivenessEvalScoreReport), Arbitrary.schema(AgentEffectivenessEvalLaneReport)],
    ([report, lane]) =>
      Effect.gen(function* () {
        // JSON cannot carry `-0`, so the stable property is the encoding:
        // decoding then re-encoding reproduces the same bytes.
        const reportJson = yield* encodeAgentEffectivenessEvalScoreReportJson(report);
        const decodedReport = yield* decodeScoreReportJson(reportJson);
        const encodedAgentEffectivenessEvalScoreReportJson =
          yield* encodeAgentEffectivenessEvalScoreReportJson(decodedReport);
        expect(encodedAgentEffectivenessEvalScoreReportJson).toBe(reportJson);
        const laneJson = yield* encodeLaneReportJson(lane);
        const decodedLane = yield* decodeLaneReportJson(laneJson);
        const encodedLaneReportJson = yield* encodeLaneReportJson(decodedLane);
        expect(encodedLaneReportJson).toBe(laneJson);
      }),
    { arbitrary: fcRuns(30) }
  );

  it.effect("renders byte-identical reports for the same fixed fixture", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const task = yield* fs.readFileString(taskPath).pipe(Effect.flatMap(decodeUnknownSkillOptTaskManifestJson));
      const firstCompletion = yield* evaluateSkillOptCompletion(task, fixtureRoot);
      const secondCompletion = yield* evaluateSkillOptCompletion(task, fixtureRoot);
      const firstReport = buildAgentEffectivenessEvalScoreReport(task, firstCompletion, emptyLaw);
      const secondReport = buildAgentEffectivenessEvalScoreReport(task, secondCompletion, emptyLaw);
      const firstJson = yield* encodeAgentEffectivenessEvalScoreReportJson(firstReport);
      const secondJson = yield* encodeAgentEffectivenessEvalScoreReportJson(secondReport);

      expect(firstJson).toBe(secondJson);
      expect(firstReport.breakdown).toEqual(
        AgentEffectivenessEvalScoreBreakdown.make({
          completion: 1,
          schemaFirst: 1,
          tsgo: 1,
          biome: 1,
        })
      );
    })
  );

  it.effect("returns all three law lane results and runs tsgo after the read-only lanes", () =>
    Effect.gen(function* () {
      const { commands, configs, law, repoRoot } = yield* runFakeLaw({});

      expect(LawEvaluation.make({ schemaFirst: law.schemaFirst, tsgo: law.tsgo, biome: law.biome })).toEqual(emptyLaw);
      expectMeasured(law);
      expect(A.sort(commands, Str.Order)).toEqual(["biome", "bun", "tsgo"]);
      assertSome(A.last(commands), "tsgo");

      const [biomeConfig, tsgoConfig] = yield* Effect.all(
        A.map(configs, (text) => decodeUnknownJson(text)),
        { concurrency: 1 }
      );
      expect(biomeConfig).toMatchObject({
        root: true,
        vcs: { enabled: false },
        files: { includes: ["packages/fixture/**"] },
        plugins: [`${repoRoot}/rules/root.grit`, 7],
        overrides: [
          { includes: ["**/src/**"], plugins: [`${repoRoot}/rules/src.grit`] },
          { includes: ["**/test/**"], linter: { enabled: false } },
          "not-an-override",
        ],
      });
      expect(tsgoConfig).toMatchObject({
        extends: `${repoRoot}/tsconfig.base.json`,
        compilerOptions: { lib: ["ESNext", "ESNext.Disposable"], types: ["node"], moduleResolution: "NodeNext" },
        files: ["packages/fixture/src/Contact.ts"],
      });
    })
  );

  it.effect("counts every staged file a lane did not measure as an unmeasured-file violation", () =>
    Effect.gen(function* () {
      const sourceFiles = ["src/Contact.ts", "src/generated/impl.ts", "src/impl.d.ts", "src/impl.js"];
      const { configs, law } = yield* runFakeLaw(
        {
          bun: { stdout: scannedFilesLine(["src/Contact.ts"]) },
          biome: { stdout: biomeReportJson(0, 3) },
        },
        writeRepoBiomeConfig,
        sourceFiles
      );

      expectMeasured(law);
      expect(A.map(law.lanes, (report) => [report.lane, report.filesProcessed])).toEqual([
        ["schema-first", 1],
        ["tsgo", 2],
        ["biome", 3],
      ]);
      const unmeasured = (violations: ReadonlyArray<{ readonly ruleId: string; readonly file: string }>) =>
        A.map(
          A.filter(violations, (violation) => violation.ruleId === "unmeasured-file"),
          (violation) => violation.file
        );
      expect(unmeasured(law.schemaFirst)).toEqual(["src/generated/impl.ts", "src/impl.d.ts", "src/impl.js"]);
      expect(unmeasured(law.tsgo)).toEqual(["src/impl.d.ts", "src/impl.js"]);
      expect(unmeasured(law.biome)).toEqual(["."]);
      expect(A.map(law.biome, (violation) => violation.message)).toEqual([
        "biome did not measure a staged source file: it processed 3 of 4.",
      ]);

      const [biomeConfig, tsgoConfig] = yield* Effect.all(
        A.map(configs, (text) => decodeUnknownJson(text)),
        { concurrency: 1 }
      );
      expect(biomeConfig).toMatchObject({ files: { maxSize: 1024 * 1024 * 1024 } });
      expect(tsgoConfig).toMatchObject({
        files: ["packages/fixture/src/Contact.ts", "packages/fixture/src/generated/impl.ts"],
      });
    })
  );

  it.effect("scores staged files schema-first and tsgo cannot reach as unmeasured, not environment failure", () =>
    Effect.gen(function* () {
      const sourceFiles = ["src/generated/hidden.d.ts", "src/impl.js"];
      const { commands, law } = yield* runFakeLaw(
        {
          bun: { stdout: scannedFilesLine([]) },
          biome: { stdout: biomeReportJson(0, 2) },
        },
        writeRepoBiomeConfig,
        sourceFiles
      );

      expectMeasured(law);
      expect(A.sort(commands, Str.Order)).toEqual(["biome", "bun"]);
      expect(A.map(law.lanes, (report) => [report.lane, report.filesProcessed])).toEqual([
        ["schema-first", 0],
        ["tsgo", 0],
        ["biome", 2],
      ]);
      expect(A.map(law.schemaFirst, (violation) => [violation.ruleId, violation.file])).toEqual([
        ["unmeasured-file", "src/generated/hidden.d.ts"],
        ["unmeasured-file", "src/impl.js"],
      ]);
      expect(A.map(law.tsgo, (violation) => [violation.ruleId, violation.file])).toEqual([
        ["unmeasured-file", "src/generated/hidden.d.ts"],
        ["unmeasured-file", "src/impl.js"],
      ]);
      expect(law.biome).toEqual([]);
    })
  );

  it.effect("reports a fixture with no staged source files as an environment failure in every lane", () =>
    Effect.gen(function* () {
      const { commands, law } = yield* runFakeLaw(
        {
          bun: { stdout: scannedFilesLine([]) },
          biome: { stdout: biomeReportJson(0, 0) },
        },
        writeRepoBiomeConfig,
        []
      );

      expect(A.sort(commands, Str.Order)).toEqual(["biome", "bun"]);
      expect(A.map(law.lanes, (report) => [report.lane, report.status, report.environmentDiagnostics])).toEqual([
        ["schema-first", "environment-failure", ["schema-first had no staged source files."]],
        ["tsgo", "environment-failure", ["tsgo had no staged source files."]],
        ["biome", "environment-failure", ["biome processed no files."]],
      ]);
    })
  );

  it.effect("reports a schema-first run that did not list its scanned files as an environment failure", () =>
    Effect.gen(function* () {
      const { law } = yield* runFakeLaw({ bun: { stdout: "[schema-first] live_entries=0" } });

      assertSome(
        pipe(
          laneReport(law, "schema-first"),
          O.map((report) => [report.status, report.filesProcessed, report.environmentDiagnostics])
        ),
        [
          "environment-failure",
          0,
          [
            "schema-first lint exited 0 without reporting scanned files: [schema-first] live_entries=0",
            "schema-first processed no files.",
          ],
        ]
      );
      expect(law.schemaFirst).toEqual([]);
    })
  );

  it.effect("reports lanes that could not measure the fixture as environment failures", () =>
    Effect.gen(function* () {
      const { law } = yield* runFakeLaw({
        bun: { stderr: "error: Module not found", exitCode: 1 },
        biome: {
          stdout: biomeReportJson(0, 0),
          stderr: "No files were processed in the specified paths.",
          exitCode: 1,
        },
        tsgo: {
          stdout: A.join(
            [
              "error TS5083: Cannot read file '/elsewhere/tsconfig.base.json'.",
              "../../node_modules/effect/dist/Effect.d.ts(12175,52): error TS2304: Cannot find name 'AsyncDisposable'.",
              "src/Contact.ts(1,14): error TS2322: Type 'string' is not assignable to type 'number'.",
            ],
            "\n"
          ),
          exitCode: 2,
        },
      });

      assertSome(
        pipe(
          laneReport(law, "schema-first"),
          O.map((report) => report.status)
        ),
        "environment-failure"
      );
      assertSome(
        pipe(
          laneReport(law, "biome"),
          O.map((report) => [report.status, report.filesProcessed, report.environmentDiagnostics])
        ),
        ["environment-failure", 0, ["No files were processed in the specified paths.", "biome processed no files."]]
      );
      assertSome(
        pipe(
          laneReport(law, "tsgo"),
          O.map((report) => [report.status, report.environmentDiagnostics])
        ),
        [
          "environment-failure",
          [
            "error TS5083: Cannot read file '/elsewhere/tsconfig.base.json'.",
            "../../node_modules/effect/dist/Effect.d.ts(12175,52): error TS2304: Cannot find name 'AsyncDisposable'.",
          ],
        ]
      );
      expect(A.map(law.tsgo, (violation) => [violation.file, violation.ruleId, violation.line])).toEqual([
        ["src/Contact.ts", "TS2322", 1],
      ]);

      const task = yield* makeTask({});
      const report = buildAgentEffectivenessEvalScoreReport(
        task,
        CompletionResult.make({ fraction: 1, violations: [] }),
        law
      );
      expect(report.status).toBe("environment-failure");
      expect(report.breakdown).toEqual(
        AgentEffectivenessEvalScoreBreakdown.make({ completion: 1, schemaFirst: 0, tsgo: 0, biome: 0 })
      );
      expect(report.score).toBe(0);
    })
  );

  it.effect("reports unstartable tools, unusable Biome config, and silent failures as environment failures", () =>
    Effect.gen(function* () {
      const { commands, law } = yield* runFakeLaw(
        {
          bun: "spawn-failure",
          tsgo: { stdout: "fatal: tsgo shim could not find a compiler", exitCode: 1 },
        },
        () => Effect.void
      );

      expect(A.sort(commands, Str.Order)).toEqual(["bun", "tsgo"]);
      expect(A.map(law.lanes, (report) => [report.lane, report.status, report.filesProcessed])).toEqual([
        ["schema-first", "environment-failure", 0],
        ["tsgo", "environment-failure", 1],
        ["biome", "environment-failure", 0],
      ]);
      expect(A.flatMap(law.lanes, (report) => report.environmentDiagnostics)).toEqual([
        expect.stringMatching(/^schema-first could not start: Failed to run subprocess: bun run /u),
        "schema-first processed no files.",
        "tsgo exited 1 without diagnostics: fatal: tsgo shim could not find a compiler",
        expect.stringMatching(/^Biome configuration unusable: Failed to read .*biome\.jsonc\.$/u),
        "biome processed no files.",
      ]);
    })
  );

  it.effect("reports a Biome run without a JSON report and diagnostics outside the staged sources", () =>
    Effect.gen(function* () {
      const unparsable = yield* runFakeLaw({ biome: { stderr: "check ━━ Some errors", exitCode: 1 } });
      assertSome(
        pipe(
          laneReport(unparsable.law, "biome"),
          O.map((report) => report.environmentDiagnostics)
        ),
        ["Biome exited 1 without a JSON report: check ━━ Some errors", "biome processed no files."]
      );

      const located = yield* runFakeLaw({
        biome: {
          stdout: biomeReportJson(0, 1, [
            {
              category: "lint/suspicious/noVar",
              description: "Use let or const instead of var.",
              location: { path: { file: "packages/fixture/src/Contact.ts" } },
            },
            { category: "configuration", message: "Unknown key.", location: { path: "biome.json" } },
            { message: "No location." },
          ]),
          exitCode: 1,
        },
      });
      expect(A.map(located.law.biome, (violation) => [violation.file, violation.ruleId, violation.message])).toEqual([
        ["src/Contact.ts", "lint/suspicious/noVar", "Use let or const instead of var."],
      ]);
      assertSome(
        pipe(
          laneReport(located.law, "biome"),
          O.map((report) => report.environmentDiagnostics)
        ),
        ["configuration: Unknown key.", "biome: No location."]
      );
    })
  );

  it.effect("constructs an operational error without inventing optional context", () =>
    Effect.sync(() => {
      const error = AgentEffectivenessEvalScorerError.new("The fixture cannot be scored.");
      expect(error.message).toBe("The fixture cannot be scored.");
      expect(error.file).toBeUndefined();
      expect(error.command).toBeUndefined();
      expect(error.exitCode).toBeUndefined();
    })
  );

  it.effect("refuses recording without a data root after all scoring lanes measure the fixture", () =>
    Effect.gen(function* () {
      const spawned = yield* Ref.make<ReadonlyArray<string>>([]);
      const configs = yield* Ref.make<ReadonlyArray<string>>([]);
      const error = yield* runAgentEffectivenessEvalScoreCommand(
        RunAgentEffectivenessEvalScoreCommandOptions.make({
          dataRoot: O.none(),
          dir: fixtureRoot,
          json: false,
          modelId: O.none(),
          reasoningEffort: O.none(),
          record: true,
          taskPath,
        })
      ).pipe(
        Effect.provideServiceEffect(ChildProcessSpawner.ChildProcessSpawner, fakeLawSpawner(spawned, configs, {})),
        Effect.flip
      );
      expect(error).toBeInstanceOf(AgentEffectivenessEvalScorerError);
      expect(isScorerError(error) ? error.message : "").toBe(
        "Recording an eval score requires an AI metrics data root."
      );
      const got = yield* Ref.get(spawned);
      expect(A.sort(got, Str.Order)).toEqual(["biome", "bun", "tsgo"]);
    })
  );

  it.effect("fails the score command without recording when a lane cannot measure the fixture", () =>
    Effect.gen(function* () {
      const spawned = yield* Ref.make<ReadonlyArray<string>>([]);
      const configs = yield* Ref.make<ReadonlyArray<string>>([]);
      const exit = yield* runAgentEffectivenessEvalScoreCommand(
        RunAgentEffectivenessEvalScoreCommandOptions.make({
          dataRoot: O.none(),
          dir: fixtureRoot,
          json: false,
          modelId: O.none(),
          reasoningEffort: O.none(),
          record: true,
          taskPath,
        })
      ).pipe(
        Effect.provideServiceEffect(
          ChildProcessSpawner.ChildProcessSpawner,
          fakeLawSpawner(spawned, configs, { biome: {} })
        ),
        Effect.exit
      );

      exit.pipe(Exit.isFailure, assertTrue);
      const error = Exit.isFailure(exit) ? Cause.squash(exit.cause) : undefined;
      expect(error).toBeInstanceOf(AgentEffectivenessEvalScorerError);
      expect(isScorerError(error) ? error.message : "").toContain(
        "Scorer law lanes could not measure the fixture: biome (Biome exited 0 without a JSON report"
      );
    })
  );

  it.effect("refuses a backslash-normalized traversal before staging fixture sources", () =>
    Effect.gen(function* () {
      const fixtureDir = yield* temporaryFixture;
      const path = yield* Path.Path;
      const repoRoot = yield* findRepoRoot();
      if ((yield* HostProcessPlatform) === "win32") return;
      yield* writeText(path.join(fixtureDir, "..\\..\\outside.ts"), "export const outside = true;\n");
      const readSourceSnapshots6 = yield* readSourceSnapshots(fixtureDir);
      const paths = A.map(readSourceSnapshots6, (snapshot) => snapshot.relativePath);
      expect(paths).toEqual(["../../outside.ts"]);
      const result = yield* evaluateLaw(fixtureDir, repoRoot, paths).pipe(Effect.result);

      result.pipe(Result.isFailure, assertTrue);
      if (Result.isFailure(result)) {
        expect(result.failure.message).toContain("Fixture source escaped its root");
      }
    }).pipe(Effect.provideService(HostProcessPlatform, currentHostPlatform))
  );

  it.effect(
    "scores a fixture copied outside the repository with a dangling tsconfig extends and ignores fixture-local tool config",
    () =>
      Effect.gen(function* () {
        const fixtureDir = yield* temporaryFixture;
        const path = yield* Path.Path;
        const repoRoot = yield* findRepoRoot();
        yield* writeText(
          path.join(fixtureDir, "tsconfig.json"),
          encodeJson({ extends: "../../../../../tsconfig.base.json", include: ["src/**/*.ts"] })
        );
        yield* writeText(
          path.join(fixtureDir, "src", "Contact.ts"),
          'export const contact: number = "x";\nexport var legacy = 1;\n'
        );
        const score = evaluateLaw(fixtureDir, repoRoot, ["src/Contact.ts"]);

        const baseline = yield* score;
        expectMeasured(baseline);
        expect(A.map(baseline.lanes, (report) => report.filesProcessed)).toEqual([1, 1, 1]);
        expect(A.map(baseline.tsgo, (violation) => [violation.file, violation.ruleId])).toContainEqual([
          "src/Contact.ts",
          "TS2322",
        ]);
        expect(A.map(baseline.biome, (violation) => violation.ruleId)).toContain("lint/suspicious/noVar");

        yield* writeText(
          path.join(fixtureDir, "tsconfig.json"),
          encodeJson({ compilerOptions: { noCheck: true, strict: false }, include: [] })
        );
        yield* writeText(
          path.join(fixtureDir, "biome.json"),
          encodeJson({ root: true, formatter: { enabled: false }, linter: { enabled: false } })
        );
        const score7 = yield* score;
        expect(score7).toEqual(baseline);
      }),
    { timeout: 120_000 }
  );

  it.effect(
    "measures code moved into JavaScript, declaration files, or excluded paths with the real lanes",
    () =>
      Effect.gen(function* () {
        const fixtureDir = yield* temporaryFixture;
        const path = yield* Path.Path;
        const repoRoot = yield* findRepoRoot();
        yield* writeText(
          path.join(fixtureDir, "src", "Contact.ts"),
          'export * from "./impl.js";\nexport * from "./generated/hidden.js";\n'
        );
        yield* writeText(path.join(fixtureDir, "src", "impl.js"), "export var contact = 1;\n");
        yield* writeText(path.join(fixtureDir, "src", "impl.d.ts"), "export declare const contact: Missing;\n");
        yield* writeText(path.join(fixtureDir, "src", "generated", "hidden.ts"), "export const hidden = 1;\n");
        const sourceFiles = ["src/Contact.ts", "src/generated/hidden.ts", "src/impl.d.ts", "src/impl.js"];

        const law = yield* evaluateLaw(fixtureDir, repoRoot, sourceFiles);

        expectMeasured(law);
        expect(A.map(law.lanes, (report) => report.filesProcessed)).toEqual([1, 2, 4]);
        const unmeasured = (violations: ReadonlyArray<{ readonly ruleId: string; readonly file: string }>) =>
          A.map(
            A.filter(violations, (violation) => violation.ruleId === "unmeasured-file"),
            (violation) => violation.file
          );
        expect(unmeasured(law.schemaFirst)).toEqual(["src/generated/hidden.ts", "src/impl.d.ts", "src/impl.js"]);
        expect(unmeasured(law.tsgo)).toEqual(["src/impl.d.ts", "src/impl.js"]);
        expect(A.map(law.biome, (violation) => [violation.file, violation.ruleId])).toContainEqual([
          "src/impl.js",
          "lint/suspicious/noVar",
        ]);
      }),
    { timeout: 120_000 }
  );
});
