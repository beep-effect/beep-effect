import { ScriptedSpawner } from "@beep/commands/ScriptedSpawner";
import { Git, GitCommandError } from "@beep/git/Git";
import {
  BakeCheckReport,
  BakeConfig,
  BakeLocalInputs,
  BakeManifestJson,
  BakePlan,
  BakePlanJson,
  BakePlanStep,
  BakeReport,
  BakeReportJson,
  DEFAULT_RUNNER_BASE_AMI_PARAMETER,
  makeBakeScriptForTesting,
  pendingWhileNotFoundForTesting,
  RUNNER_IMAGE_PIN_FILE,
  RunnersCommandError,
  RunnersService,
  RunnersServiceLive,
  readPostedConsoleForTesting,
  resolveBakeMode,
  runAwsForTesting,
  runBakeCommandForTesting,
  writeBakeReportForTesting,
} from "@beep/repo-cli/commands/Runners";
import { findRepoRoot } from "@beep/repo-utils/Root";
import { Sha256Hex } from "@beep/schema";
import { it } from "@beep/test-runner";
import { fcRuns } from "@beep/test-runner/FastCheckRuns";
import { NodeCrypto } from "@effect/platform-node";
import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem";
import * as NodePath from "@effect/platform-node/NodePath";
import { describe, expect } from "@effect/vitest";
import { assertSome } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as Console from "effect/Console";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { constant, pipe } from "effect/Function";
import * as Layer from "effect/Layer";
import * as Match from "effect/Match";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as Ref from "effect/Ref";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import * as TestConsole from "effect/testing/TestConsole";
import { provideSpawner } from "./support/ScriptedProcess.ts";

const decodeBakeConfig = S.decodeEffect(BakeConfig);

const digest = Sha256Hex.make("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
const bunArchiveDigest = Sha256Hex.make("951ee2aee855f08595aeec6225226a298d3fea83a3dcd6465c09cbccdf7e848f");
const pinnedAmiId = "ami-0123456789abcdef0";
const bakedAmiId = "ami-0badc0de0badc0de";
const pinSource = (amiId: string) =>
  `export const productionConfig = {\n  image: { amiId: "${amiId}", rootDeviceName: "/dev/xvda" },\n};\n`;
const isPinFile = Str.endsWith(RUNNER_IMAGE_PIN_FILE);
const PinnedFileSystem = Layer.effect(
  FileSystem.FileSystem,
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const pin = yield* Ref.make(pinSource(pinnedAmiId));
    return FileSystem.FileSystem.of({
      ...fs,
      readFileString: Effect.fn("RunnerBakeTest.readFileString")(
        (...[file, encoding]: Parameters<typeof fs.readFileString>) =>
          isPinFile(file) ? Ref.get(pin) : fs.readFileString(file, encoding)
      ),
      writeFileString: Effect.fn("RunnerBakeTest.writeFileString")(
        (...[file, data, options]: Parameters<typeof fs.writeFileString>) =>
          isPinFile(file) ? Ref.set(pin, data) : fs.writeFileString(file, data, options)
      ),
    });
  })
).pipe(Layer.provide(NodeFileSystem.layer));
const PlatformLayer = Layer.mergeAll(NodeCrypto.layer, PinnedFileSystem, NodePath.layer);

// `Git` is built over the scripted spawner, so the kit's `HEAD` read reaches the stub's answer (W2).
const withGit = <ROut, E, RIn>(spawner: ScriptedSpawner, platform: Layer.Layer<ROut, E, RIn>) =>
  Layer.provideMerge(Git.layer, Layer.merge(spawner.layer, platform));
const spawnArgv = (spawner: ScriptedSpawner) => A.map(spawner.spawns, (spawn) => [spawn.command, ...spawn.args]);

const withTempDirectory = <Result, Error, Requirements>(
  use: (tmpDir: string) => Effect.Effect<Result, Error, Requirements>
) =>
  Effect.acquireUseRelease(
    Effect.flatMap(FileSystem.FileSystem, (fs) => fs.makeTempDirectory()),
    use,
    (tmpDir) => Effect.flatMap(FileSystem.FileSystem, (fs) => fs.remove(tmpDir, { recursive: true }).pipe(Effect.orDie))
  );

const report = (priorPin: O.Option<string>) =>
  BakeReport.make({
    amiId: "ami-0123456789abcdef0",
    lockfileSha256: digest,
    bunArchiveSha256: bunArchiveDigest,
    bunVersion: "1.3.14",
    baseAmiId: "ami-0fedcba9876543210",
    priorPin,
    pinFile: RUNNER_IMAGE_PIN_FILE,
    startedAt: "2026-08-13T12:00:00.000Z",
    completedAt: "2026-08-13T12:10:00.000Z",
  });

const makePlan = () =>
  BakePlan.make({
    lockfileSha256: digest,
    bunArchiveSha256: bunArchiveDigest,
    bunVersion: "1.3.14",
    gitRevision: "0123456789abcdef0123456789abcdef01234567",
    requiredFlags: ["--subnet", "--security-group"],
    invariants: ["beep-ci=runner"],
    steps: [BakePlanStep.make({ name: "resolve-base-ami", argv: ["aws", "ssm", "get-parameter"] })],
  });

const checkReport = (fresh: boolean) =>
  BakeCheckReport.make({
    amiId: "ami-0123456789abcdef0",
    expectedLockfileSha256: digest,
    actualLockfileSha256: fresh ? O.some(digest) : O.none(),
    expectedBunArchiveSha256: bunArchiveDigest,
    actualBunArchiveSha256: fresh ? O.some(bunArchiveDigest) : O.none(),
    expectedBunVersion: "1.3.14",
    actualBunVersion: fresh ? O.some("1.3.14") : O.some("1.3.13"),
    lockfileMatches: fresh,
    bunArchiveMatches: fresh,
    bunVersionMatches: fresh,
    fresh,
  });

const bakeOptions = () => ({
  plan: false,
  check: false,
  json: false,
  region: "us-east-1",
  subnet: O.some("subnet-0123456789abcdef0"),
  securityGroup: O.some("sg-0123456789abcdef0"),
  instanceProfile: O.some("beep-runners-bake"),
  baseAmiParameter: DEFAULT_RUNNER_BASE_AMI_PARAMETER,
  instanceType: "r7a.2xlarge",
  tags: O.none<Record<string, string>>(),
  report: O.none<string>(),
  manifest: O.none<string>(),
});

const bakeConfig = (instanceProfile: O.Option<string> = O.none()) =>
  BakeConfig.make({
    region: "us-east-1",
    subnetId: "subnet-0123456789abcdef0",
    securityGroupId: "sg-0123456789abcdef0",
    instanceProfile,
    bakeTimestamp: 1786640400000,
  });

const argumentAfter = (argv: ReadonlyArray<string>, flag: string): O.Option<string> =>
  pipe(
    argv,
    A.dropWhile((value) => !Str.Equivalence(value, flag)),
    A.drop(1),
    A.head
  );

// Each kit read of the bake guard, failed without an exit code (git never ran) and with one, and the wording it keeps.
const bakeSpawnFailure = { detail: "ENOENT" };
const bakeExitFailure = { exitCode: 128 };
const NO_CANONICAL_REMOTE = "No Git remote points at github.com/beep-effect/beep-effect";
const bakeGitFailureCases = [
  {
    operation: "configList",
    fields: bakeSpawnFailure,
    expected: "Failed to list Git remotes for the bake reachability check.",
  },
  { operation: "configList", fields: bakeExitFailure, expected: NO_CANONICAL_REMOTE },
  { operation: "remoteUrl", fields: bakeSpawnFailure, expected: NO_CANONICAL_REMOTE },
  { operation: "remoteUrl", fields: bakeExitFailure, expected: NO_CANONICAL_REMOTE },
  {
    operation: "branchList",
    fields: bakeSpawnFailure,
    expected: "Failed to check remote reachability of the bake revision.",
  },
  {
    operation: "branchList",
    fields: bakeExitFailure,
    expected: "is not reachable from any github.com/beep-effect/beep-effect remote branch",
  },
  { operation: "status", fields: bakeSpawnFailure, expected: "Failed to inspect runner bake inputs in Git." },
  { operation: "status", fields: bakeExitFailure, expected: "Failed to inspect runner bake inputs in Git." },
] as const;

// Unexpected commands exit nonzero with the old guard's message instead of dying.
// The scripted git answers the kit's argv: `config --list -z` names the remotes, `remote get-url` prints one, and
// `branch --list --remotes --contains` prints `%(HEAD)%00%(refname:short)%00%(objectname)` lines (W7b).
const BAKE_SHA = "0123456789abcdef0123456789abcdef01234567";
const scriptedBakeGit = (
  args: ReadonlyArray<string>,
  remotes: ReadonlyArray<readonly [string, string]>,
  containing: ReadonlyArray<string>
): string =>
  Match.value(args).pipe(
    Match.when(A.contains("status"), () => ""),
    Match.when(A.contains("--list"), () =>
      A.contains(args, "config")
        ? A.join(
            A.map(remotes, ([name, url]) => `remote.${name}.url\n${url}\0`),
            ""
          )
        : A.join(
            A.map(containing, (name) => ` \0${name}\0${BAKE_SHA}\n`),
            ""
          )
    ),
    Match.when(A.contains("get-url"), () =>
      O.getOrElse(
        O.map(
          A.findFirst(remotes, ([name]) => A.contains(args, name)),
          ([, url]) => `${url}\n`
        ),
        () => ""
      )
    ),
    Match.orElse(() => BAKE_SHA)
  );

const makeBakeSpawner = (
  consoleOutput: string,
  git: { readonly remotes?: ReadonlyArray<readonly [string, string]>; readonly contains?: ReadonlyArray<string> } = {}
) =>
  ScriptedSpawner.make((command, args) =>
    Match.value(command).pipe(
      Match.when("git", () => ({
        stdout: scriptedBakeGit(
          args,
          git.remotes ?? [["origin", "https://github.com/beep-effect/beep-effect.git"]],
          git.contains ?? ["origin/main"]
        ),
      })),
      Match.when("aws", () =>
        Match.value(args).pipe(
          Match.when(A.contains("get-parameter"), () => ({ stdout: '{"Parameter":{"Value":"ami-base"}}' })),
          Match.when(A.contains("run-instances"), () => ({ stdout: '{"Instances":[{"InstanceId":"i-bake"}]}' })),
          Match.when(A.contains("describe-instances"), () => ({ stdout: '["stopped"]' })),
          Match.when(A.contains("get-console-output"), () => ({ stdout: `{"Output":"${consoleOutput}"}` })),
          Match.when(A.contains("create-image"), () => ({ stdout: `{"ImageId":"${bakedAmiId}"}` })),
          Match.when(A.contains("describe-images"), () => ({ stdout: '["available"]' })),
          Match.when(A.contains("terminate-instances"), () => ({ stdout: "{}" })),
          Match.orElse(() => ({ exit: 1, stderr: `unexpected aws command: ${A.join(args, " ")}` }))
        )
      ),
      Match.orElse(() => ({ exit: 1, stderr: `unexpected command: ${command}` }))
    )
  );

const stubService = (fresh: boolean) => ({
  plan: Effect.succeed(makePlan()),
  check: () => Effect.succeed(checkReport(fresh)),
  checkManifest: () => Effect.succeed(checkReport(fresh)),
  bake: () => O.none().pipe(report, Effect.succeed),
});

const runWithStubService = (fresh: boolean, options: ReturnType<typeof bakeOptions>) =>
  runBakeCommandForTesting(options, stubService(fresh));

describe("runner bake schemas", () => {
  it.effect("round-trips configuration defaults and plan JSON", () =>
    Effect.gen(function* () {
      const config = yield* decodeBakeConfig({
        region: "us-east-1",
        subnetId: "subnet-0123456789abcdef0",
        securityGroupId: "sg-0123456789abcdef0",
        instanceProfile: "beep-runners-bake",
        bakeTimestamp: 1786640400000,
      });
      expect(config.baseAmiSsmParameter).toBe(DEFAULT_RUNNER_BASE_AMI_PARAMETER);
      expect(config.instanceType).toBe("r7a.2xlarge");

      const plan = BakePlan.make({
        lockfileSha256: digest,
        bunArchiveSha256: bunArchiveDigest,
        bunVersion: "1.3.14",
        gitRevision: "0123456789abcdef0123456789abcdef01234567",
        requiredFlags: ["--subnet"],
        invariants: ["beep-ci=runner"],
        steps: [],
      });
      const encoded = yield* BakePlanJson.encode(plan);
      const decoded1 = yield* BakePlanJson.decode(encoded);
      expect(decoded1).toStrictEqual(plan);
    })
  );

  it.effect("round-trips a report with an optional prior pin", () =>
    Effect.gen(function* () {
      const original = report(O.some("ami-00112233445566778"));
      const encoded = yield* BakeReportJson.encode(original);
      const decoded2 = yield* BakeReportJson.decode(encoded);
      expect(decoded2).toStrictEqual(original);
    })
  );

  it.effect.prop(
    "round-trips arbitrary reports through the JSON codec",
    [BakeReport],
    ([original]) =>
      Effect.gen(function* () {
        const encoded = yield* BakeReportJson.encode(BakeReport.make(original));
        const decoded3 = yield* BakeReportJson.decode(encoded);
        expect(decoded3).toStrictEqual(BakeReport.make(original));
      }),
    { arbitrary: fcRuns(100) }
  );
});

describe("runner image manifest checks", () => {
  it.layer(PlatformLayer, { timeout: "10 seconds" })((it) => {
    it.effect("checks all freshness keys and the intended pin without AWS credentials", () =>
      withTempDirectory(
        Effect.fnUntraced(function* (tmpDir) {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const manifestPath = path.join(tmpDir, "runner-image.json");
          const spawner = ScriptedSpawner.make((command, args) =>
            command === "git"
              ? { stdout: A.contains(args, "status") ? "" : "0123456789abcdef0123456789abcdef01234567" }
              : { exit: 1, stderr: "manifest checks must never invoke AWS" }
          );
          const testLayer = RunnersServiceLive.pipe(Layer.provide(withGit(spawner, PlatformLayer)));
          yield* Effect.gen(function* () {
            const service = yield* RunnersService;
            const inputs = yield* service.plan;
            const current = BakeReport.make({
              ...report(O.none()),
              lockfileSha256: inputs.lockfileSha256,
              bunArchiveSha256: inputs.bunArchiveSha256,
              bunVersion: inputs.bunVersion,
            });
            const write = (value: BakeReport) =>
              BakeReportJson.encode(value).pipe(Effect.flatMap((json) => fs.writeFileString(manifestPath, json)));
            yield* write(current);
            expect((yield* service.checkManifest(manifestPath)).fresh).toBe(true);
            const observed = yield* BakeManifestJson.encode(current);
            yield* fs.writeFileString(manifestPath, observed);
            expect((yield* service.checkManifest(manifestPath)).fresh).toBe(true);
            for (const stale of [
              BakeReport.make({ ...current, lockfileSha256: digest }),
              BakeReport.make({ ...current, bunArchiveSha256: bunArchiveDigest }),
              BakeReport.make({ ...current, bunVersion: "0.0.0" }),
            ]) {
              yield* write(stale);
              expect((yield* service.checkManifest(manifestPath)).fresh).toBe(false);
            }
            yield* write(BakeReport.make({ ...current, amiId: "ami-other" }));
            expect((yield* Effect.flip(service.checkManifest(manifestPath))).message).toContain("production AMI pin");
            yield* fs.writeFileString(manifestPath, "{}");
            expect((yield* Effect.flip(service.checkManifest(manifestPath))).message).toContain("Invalid intended");
          }).pipe(
            Effect.provideServiceEffect(
              RunnersService,
              testLayer.pipe(Layer.fresh, Layer.build, Effect.map(Context.get(RunnersService)))
            )
          );
          expect(A.dedupe(A.map(spawner.spawns, (spawn) => spawn.command))).toEqual(["git"]);
        })
      )
    );
  });

  it.effect("requires check mode and routes manifest checks to the AWS-free service", () =>
    Effect.gen(function* () {
      const invalid = yield* Effect.flip(
        runWithStubService(true, { ...bakeOptions(), manifest: O.some("image.json") })
      );
      expect(invalid.message).toContain("--manifest requires --check");
      yield* runBakeCommandForTesting(
        { ...bakeOptions(), check: true, manifest: O.some("image.json") },
        {
          ...stubService(true),
          check: () => Effect.die("manifest mode must not query the live image"),
        }
      );
    })
  );

  it.effect("reports a stale intended manifest without querying the live AMI", () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(
        runBakeCommandForTesting(
          { ...bakeOptions(), check: true, manifest: O.some("image.json") },
          { ...stubService(false), check: () => Effect.die("manifest mode must not query the live image") }
        )
      );
      expect(error.message).toBe("runners bake --check: intended AMI manifest is stale.");
      const logLines4 = yield* TestConsole.logLines;
      expect(logLines4).toStrictEqual(["AMI: ami-0123456789abcdef0\nlockfile: stale\nbun version: stale\nfresh: no"]);
    }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
  );
});

describe("runner bake report writer", () => {
  it.layer(PlatformLayer, { timeout: "10 seconds" })((it) => {
    it.effect("writes schema-encoded bytes without leaking a raw Option", () =>
      withTempDirectory(
        Effect.fnUntraced(function* (tmpDir) {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const reportPath = path.join(tmpDir, "nested", "bake-report.json");
          yield* writeBakeReportForTesting(reportPath, report(O.some("ami-00112233445566778")));
          const bytes = yield* fs.readFileString(reportPath);
          expect(bytes).not.toContain('"_id":"Option"');
          expect(bytes).toContain('"priorPin":"ami-00112233445566778"');
          assertSome((yield* BakeReportJson.decode(bytes)).priorPin, "ami-00112233445566778");
        })
      )
    );
  });

  it.layer(PlatformLayer, { timeout: "10 seconds" })((it) => {
    it.effect("maps report-directory creation failures", () =>
      withTempDirectory(
        Effect.fnUntraced(function* (tmpDir) {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const blockerPath = path.join(tmpDir, "blocker");
          const reportPath = path.join(blockerPath, "bake-report.json");
          yield* fs.writeFileString(blockerPath, "not a directory");
          const error = yield* Effect.flip(writeBakeReportForTesting(reportPath, report(O.none())));
          expect(error.message).toBe(`Failed to create the report directory for ${reportPath}.`);
        })
      )
    );
  });
});

describe("runner bake planning and argv", () => {
  it.effect("parses plan, check, and default bake modes", () =>
    Effect.gen(function* () {
      const resolvedBakeMode = yield* resolveBakeMode(true, false);
      expect(resolvedBakeMode).toBe("plan");
      const resolvedBakeMode5 = yield* resolveBakeMode(false, true);
      expect(resolvedBakeMode5).toBe("check");
      const resolvedBakeMode6 = yield* resolveBakeMode(false, false);
      expect(resolvedBakeMode6).toBe("bake");
      const error = yield* Effect.flip(resolveBakeMode(true, true));
      expect(error.message).toBe("runners bake: --plan and --check are mutually exclusive.");
    })
  );

  it.effect("renders plan, fresh check, and bake reports through the command handler", () =>
    Effect.gen(function* () {
      yield* runWithStubService(true, { ...bakeOptions(), plan: true });
      yield* runWithStubService(true, { ...bakeOptions(), check: true });
      yield* runWithStubService(true, bakeOptions());
      const logLines7 = yield* TestConsole.logLines;
      expect(logLines7).toStrictEqual([
        "lockfile sha256: e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855\nbun version: 1.3.14\ngit revision: 0123456789abcdef0123456789abcdef01234567\nrequired flags: --subnet, --security-group\nresolve-base-ami: aws ssm get-parameter",
        "AMI: ami-0123456789abcdef0\nlockfile: fresh\nbun version: fresh\nfresh: yes",
        "baked AMI: ami-0123456789abcdef0\nbase AMI: ami-0fedcba9876543210\nlockfile sha256: e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855\nbun version: 1.3.14\npinned in: packages/tooling/infra/ci-runners/src/Config.ts",
      ]);
    }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
  );

  it.effect("fails a stale check after rendering its report", () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(runWithStubService(false, { ...bakeOptions(), check: true }));
      expect(error.message).toBe("runners bake --check: live AMI is stale.");
      const logLines8 = yield* TestConsole.logLines;
      expect(logLines8).toStrictEqual(["AMI: ami-0123456789abcdef0\nlockfile: stale\nbun version: stale\nfresh: no"]);
    }).pipe(Effect.provideServiceEffect(Console.Console, TestConsole.make))
  );

  it.effect("reports each missing required bake flag", () =>
    Effect.gen(function* () {
      const missingSubnet = yield* Effect.flip(runWithStubService(true, { ...bakeOptions(), subnet: O.none() }));
      expect(missingSubnet.message).toBe("runners bake: --subnet is required.");

      const missingSecurityGroup = yield* Effect.flip(
        runWithStubService(true, { ...bakeOptions(), securityGroup: O.none() })
      );
      expect(missingSecurityGroup.message).toBe("runners bake: --security-group is required.");

      // --instance-profile is optional: launcher guardrails deny profiled launches.
      yield* runWithStubService(true, { ...bakeOptions(), instanceProfile: O.none() });
    })
  );

  it.layer(NodeCrypto.layer, { timeout: "10 seconds" })((it) => {
    it.effect("passes AWS an explicit global-region argv without a shell", () =>
      Effect.gen(function* () {
        const spawner = ScriptedSpawner.make(() => ({ stdout: '{"Images":[]}' }));
        const output = yield* runAwsForTesting("us-east-1", ["ec2", "describe-images", "--image-ids", "ami-123"]).pipe(
          provideSpawner(spawner)
        );
        expect(output).toBe('{"Images":[]}');
        expect(spawnArgv(spawner)).toStrictEqual([
          ["aws", "--no-cli-pager", "--region", "us-east-1", "ec2", "describe-images", "--image-ids", "ami-123"],
        ]);
      })
    );
  });

  // The `HEAD` read fails before git answers (no exit code) or after git refuses (exit 128); the
  // clean-input probe still runs through the scripted spawner and reports a clean tree.
  const revisionFailures = [
    {
      label: "an unspawnable HEAD read",
      failure: GitCommandError.make({
        kind: "failed",
        args: ["rev-parse"],
        cwd: "/repo",
        stderr: "",
        detail: "ENOENT",
      }),
      message: "Failed to inspect the current Git revision.",
      exitCode: undefined,
    },
    {
      label: "a refused HEAD read",
      failure: GitCommandError.make({
        kind: "failed",
        args: ["rev-parse"],
        cwd: "/repo",
        exitCode: 128,
        stderr: "fatal",
      }),
      message: "Failed to resolve the current Git revision.",
      exitCode: 128,
    },
  ] as const;

  for (const { label, failure, message, exitCode } of revisionFailures) {
    it.effect(`folds ${label} into the runner revision wording`, () =>
      Effect.gen(function* () {
        const spawner = ScriptedSpawner.make((command) =>
          command === "git" ? {} : { exit: 1, stderr: "the revision probe never reaches AWS" }
        );
        const testLayer = RunnersServiceLive.pipe(
          Layer.provide(
            Layer.provideMerge(
              Git.layerTest({ status: () => Effect.succeed([]), revParse: () => Effect.fail(failure) }),
              Layer.merge(spawner.layer, PlatformLayer)
            )
          )
        );
        const error = yield* RunnersService.use((service) => service.plan).pipe(
          Effect.provideServiceEffect(
            RunnersService,
            testLayer.pipe(Layer.fresh, Layer.build, Effect.map(Context.get(RunnersService)))
          ),
          Effect.flip
        );
        expect(error.message).toBe(message);
        expect(error.exitCode).toBe(exitCode);
      })
    );
  }

  for (const { operation, fields, expected } of bakeGitFailureCases) {
    it.effect(`refuses bake after a ${operation} failure (${expected}) before AWS`, () =>
      Effect.gen(function* () {
        const spawner = makeBakeSpawner("BEEP_RUNNERS_BAKE_COMPLETE");
        const failure = GitCommandError.make({
          kind: "failed",
          args: [operation],
          cwd: "/repo",
          stderr: "fixture",
          ...fields,
        });
        const git = Git.make.pipe(
          Effect.map((live) => Git.makeTest({ ...live, [operation]: () => Effect.fail(failure) }))
        );
        const testLayer = RunnersServiceLive.pipe(Layer.provide(Layer.mergeAll(spawner.layer, PlatformLayer)));
        const error = yield* RunnersService.use((service) => service.bake(bakeConfig(), O.none())).pipe(
          Effect.provideServiceEffect(
            RunnersService,
            testLayer.pipe(Layer.fresh, Layer.build, Effect.map(Context.get(RunnersService)))
          ),
          Effect.provideServiceEffect(Git, git),
          provideSpawner(spawner),
          Effect.flip
        );
        expect(error.message).toContain(expected);
        expect(A.some(spawnArgv(spawner), A.contains("aws"))).toBe(false);
      })
    );
  }

  it.effect("records git's exit code when the bake inputs cannot be inspected", () =>
    Effect.gen(function* () {
      const spawner = makeBakeSpawner("BEEP_RUNNERS_BAKE_COMPLETE");
      const failure = GitCommandError.make({
        kind: "failed",
        args: ["status"],
        cwd: "/repo",
        stderr: "fixture",
        exitCode: 128,
      });
      const git = Git.make.pipe(Effect.map((live) => Git.makeTest({ ...live, status: () => Effect.fail(failure) })));
      const testLayer = RunnersServiceLive.pipe(Layer.provide(Layer.mergeAll(spawner.layer, PlatformLayer)));
      const error = yield* RunnersService.use((service) => service.bake(bakeConfig(), O.none())).pipe(
        Effect.provideServiceEffect(
          RunnersService,
          testLayer.pipe(Layer.fresh, Layer.build, Effect.map(Context.get(RunnersService)))
        ),
        Effect.provideServiceEffect(Git, git),
        provideSpawner(spawner),
        Effect.flip
      );
      expect(error.exitCode).toBe(128);
    })
  );

  it.effect("plans and checks freshness through the live service with a scripted spawner", () =>
    Effect.gen(function* () {
      const localPlan = yield* Ref.make(O.none<BakePlan>());
      // The script is synchronous, so it reads the plan the test stores through `Ref.getUnsafe`.
      const spawner = ScriptedSpawner.make((command, args) =>
        Match.value(command).pipe(
          Match.when("git", () => ({
            stdout: A.contains(args, "status") ? "" : "0123456789abcdef0123456789abcdef01234567",
          })),
          Match.when("aws", () =>
            pipe(
              A.contains(args, "get-parameter"),
              Match.value,
              Match.when(true, () => ({ stdout: '{"Parameter":{"Value":"ami-live"}}' })),
              Match.orElse(() => ({
                stdout: O.match(Ref.getUnsafe(localPlan), {
                  onNone: () => '{"Images":[]}',
                  onSome: (currentPlan) =>
                    `{"Images":[{"Tags":[{"Key":"beep-ci:lockfile-sha256","Value":"${currentPlan.lockfileSha256}"},{"Key":"beep-ci:bun-archive-sha256","Value":"${currentPlan.bunArchiveSha256}"},{"Key":"beep-ci:bun-version","Value":"${currentPlan.bunVersion}"}]}]}`,
                }),
              }))
            )
          ),
          Match.orElse(() => ({ exit: 1, stderr: `unexpected command: ${command}` }))
        )
      );
      const testLayer = RunnersServiceLive.pipe(Layer.provide(withGit(spawner, PlatformLayer)));
      const { check, currentPlan } = yield* Effect.gen(function* () {
        const service = yield* RunnersService;
        const currentPlan = yield* service.plan;
        yield* Ref.set(localPlan, O.some(currentPlan));
        const check = yield* service.check("us-west-2");
        return { check, currentPlan };
      }).pipe(
        Effect.provideServiceEffect(
          RunnersService,
          testLayer.pipe(Layer.fresh, Layer.build, Effect.map(Context.get(RunnersService)))
        )
      );

      expect(currentPlan.requiredFlags).toStrictEqual(["--region", "--subnet", "--security-group"]);
      expect(A.map(currentPlan.steps, (step) => step.name)).toStrictEqual([
        "resolve-base-ami",
        "launch-bake-instance",
        "wait-for-bake",
        "verify-console-marker",
        "create-image",
        "wait-for-image",
        "terminate-instance",
      ]);
      expect(check.fresh).toBe(true);
      expect(check.amiId).toBe(pinnedAmiId);
      expect(
        A.some(spawnArgv(spawner), (argv) => A.contains(argv, "describe-images") && A.contains(argv, "us-west-2"))
      ).toBe(true);
    })
  );

  it.layer(PlatformLayer, { timeout: "10 seconds" })((it) => {
    it.effect("bakes with safe JSON launch arguments, a unique AMI name, and bounded state polling", () =>
      withTempDirectory(
        Effect.fnUntraced(function* (tmpDir) {
          const path = yield* Path.Path;
          // AWS CLI v2 hands back get-console-output's Output already decoded.
          const consoleOutput = "BEEP_RUNNERS_BAKE_COMPLETE";
          const spawner = makeBakeSpawner(consoleOutput);
          const testLayer = RunnersServiceLive.pipe(Layer.provide(withGit(spawner, PlatformLayer)));
          const reportPath = path.join(tmpDir, "bake-report.json");
          const baked = yield* Effect.gen(function* () {
            const service = yield* RunnersService;
            return yield* service.bake(bakeConfig(), O.some(reportPath));
          }).pipe(
            Effect.provideServiceEffect(
              RunnersService,
              testLayer.pipe(Layer.fresh, Layer.build, Effect.map(Context.get(RunnersService)))
            )
          );
          const captured = spawnArgv(spawner);
          const runInstances = yield* A.findFirst(captured, A.contains("run-instances")).pipe(
            O.match({ onNone: () => Effect.die("missing run-instances"), onSome: Effect.succeed })
          );
          const createImage = yield* A.findFirst(captured, A.contains("create-image")).pipe(
            O.match({ onNone: () => Effect.die("missing create-image"), onSome: Effect.succeed })
          );

          expect(baked.amiId).toBe(bakedAmiId);
          assertSome(baked.priorPin, pinnedAmiId);
          expect(baked.pinFile).toBe(RUNNER_IMAGE_PIN_FILE);
          expect(
            pipe(
              argumentAfter(runInstances, "--tag-specifications"),
              O.exists(Str.startsWith('{"ResourceType":"instance","Tags":['))
            )
          ).toBe(true);
          expect(A.contains("--iam-instance-profile")(runInstances)).toBe(false);
          // Only the bake mode ships the revision to a guest clone, and it must
          // prove reachability against the canonical remote before AWS calls.
          expect(A.some(captured, A.contains("--contains"))).toBe(true);
          expect(A.some(captured, A.contains("get-url"))).toBe(true);
          assertSome(
            argumentAfter(runInstances, "--block-device-mappings"),
            '[{"DeviceName":"/dev/xvda","Ebs":{"DeleteOnTermination":true,"Encrypted":true,"Iops":3000,"Throughput":250,"VolumeSize":100,"VolumeType":"gp3"}}]'
          );
          assertSome(
            argumentAfter(createImage, "--name"),
            `beep-ci-runners-${Str.slice(0, 12)(baked.lockfileSha256)}-1786640400000`
          );
          expect(
            pipe(
              argumentAfter(createImage, "--tag-specifications"),
              O.exists(Str.includes('{"Key":"beep-ci","Value":"runner"}'))
            )
          ).toBe(true);
          expect(A.some(captured, A.contains("describe-instances"))).toBe(true);
          expect(A.some(captured, A.contains("describe-images"))).toBe(true);
          expect(A.some(captured, A.contains("wait"))).toBe(false);
        })
      )
    );
  });

  it.effect("maps propagation NotFound errors into the pending retry signal", () =>
    Effect.gen(function* () {
      // A just-created EC2 resource can 404 on describe until propagation
      // completes; that class must fold into the pending-state retry.
      const pending = yield* Effect.flip(
        pendingWhileNotFoundForTesting({
          self: Effect.fail(
            RunnersCommandError.make({
              message:
                "aws failed: An error occurred (InvalidInstanceID.NotFound) when calling the DescribeInstances operation: The instance ID 'i-bake' does not exist",
            })
          ),
          resource: "i-bake",
          notFoundCode: "InvalidInstanceID.NotFound",
        })
      );
      expect(pending._tag).toBe("AwsResourcePending");

      const passthrough = yield* Effect.flip(
        pendingWhileNotFoundForTesting({
          self: Effect.fail(RunnersCommandError.make({ message: "AccessDenied" })),
          resource: "i-bake",
          notFoundCode: "InvalidInstanceID.NotFound",
        })
      );
      expect(passthrough._tag).toBe("RunnersCommandError");
    })
  );

  it.layer(NodeCrypto.layer, { timeout: "10 seconds" })((it) => {
    it.effect("classifies an unposted post-stop console read as pending", () =>
      Effect.gen(function* () {
        // EC2 posts a stopped instance's console minutes after the stop; an
        // empty read is the propagation window, never a bake verdict.
        const pending = yield* Effect.flip(
          readPostedConsoleForTesting("us-east-1", "i-bake").pipe(provideSpawner(makeBakeSpawner("")))
        );
        expect(pending._tag).toBe("AwsResourcePending");

        // A partial publication (boot noise, no marker either way) is the same
        // propagation window: the narrating script writes from its first
        // command, so nonempty is not terminal.
        const partial = yield* Effect.flip(
          readPostedConsoleForTesting("us-east-1", "i-bake").pipe(
            provideSpawner(makeBakeSpawner("cloud-init boot noise without any marker"))
          )
        );
        expect(partial._tag).toBe("AwsResourcePending");
      })
    );
  });

  it.layer(PlatformLayer, { timeout: "10 seconds" })((it) => {
    it.effect("refuses to bake when no remote points at the canonical repository", () =>
      withTempDirectory(
        Effect.fnUntraced(function* (tmpDir) {
          const path = yield* Path.Path;
          const spawner = makeBakeSpawner("BEEP_RUNNERS_BAKE_COMPLETE", {
            remotes: [["fork", "https://github.com/someone/beep-effect-fork.git"]],
          });
          const testLayer = RunnersServiceLive.pipe(Layer.provide(withGit(spawner, PlatformLayer)));
          const error = yield* Effect.gen(function* () {
            const service = yield* RunnersService;
            return yield* Effect.flip(service.bake(bakeConfig(), O.some(path.join(tmpDir, "bake-report.json"))));
          }).pipe(
            Effect.provideServiceEffect(
              RunnersService,
              testLayer.pipe(Layer.fresh, Layer.build, Effect.map(Context.get(RunnersService)))
            )
          );
          expect(error.message).toContain("No Git remote points at github.com/beep-effect/beep-effect");
          // The guard must refuse before any AWS call reaches the spawner.
          expect(A.some(spawnArgv(spawner), A.contains("aws"))).toBe(false);
        })
      )
    );
  });

  it.layer(PlatformLayer, { timeout: "10 seconds" })((it) => {
    it.effect("refuses to bake a revision reachable only from a fork remote", () =>
      withTempDirectory(
        Effect.fnUntraced(function* (tmpDir) {
          const path = yield* Path.Path;
          const spawner = makeBakeSpawner("BEEP_RUNNERS_BAKE_COMPLETE", { contains: ["fork/feature"] });
          const testLayer = RunnersServiceLive.pipe(Layer.provide(withGit(spawner, PlatformLayer)));
          const error = yield* Effect.gen(function* () {
            const service = yield* RunnersService;
            return yield* Effect.flip(service.bake(bakeConfig(), O.some(path.join(tmpDir, "bake-report.json"))));
          }).pipe(
            Effect.provideServiceEffect(
              RunnersService,
              testLayer.pipe(Layer.fresh, Layer.build, Effect.map(Context.get(RunnersService)))
            )
          );
          expect(error.message).toContain("is not reachable from any github.com/beep-effect/beep-effect remote branch");
          expect(A.some(spawnArgv(spawner), A.contains("aws"))).toBe(false);
        })
      )
    );
  });

  it.layer(PlatformLayer, { timeout: "10 seconds" })((it) => {
    it.effect("terminates the temporary instance when bake verification fails", () =>
      withTempDirectory(
        Effect.fnUntraced(function* (tmpDir) {
          const path = yield* Path.Path;
          const consoleOutput = "BEEP_RUNNERS_BAKE_FAILED line 5: false";
          const spawner = makeBakeSpawner(consoleOutput);
          const testLayer = RunnersServiceLive.pipe(Layer.provide(withGit(spawner, PlatformLayer)));
          const error = yield* Effect.gen(function* () {
            const service = yield* RunnersService;
            return yield* Effect.flip(
              service.bake(bakeConfig(O.some("beep-runners-bake")), O.some(path.join(tmpDir, "bake-report.json")))
            );
          }).pipe(
            Effect.provideServiceEffect(
              RunnersService,
              testLayer.pipe(Layer.fresh, Layer.build, Effect.map(Context.get(RunnersService)))
            )
          );

          expect(error.message).toContain("stopped without the BEEP_RUNNERS_BAKE_COMPLETE success marker");
          expect(A.some(spawnArgv(spawner), A.contains("terminate-instances"))).toBe(true);
        })
      )
    );
  });

  it.effect("refuses dirty lockfile inputs before making an AWS call", () =>
    Effect.gen(function* () {
      // `git status --porcelain=v1 -z`: one NUL-terminated record.
      const spawner = ScriptedSpawner.make(() => ({ stdout: " M bun.lock\0" }));
      const testLayer = RunnersServiceLive.pipe(Layer.provide(withGit(spawner, PlatformLayer)));
      const error = yield* Effect.gen(function* () {
        const service = yield* RunnersService;
        return yield* Effect.flip(service.plan);
      }).pipe(
        Effect.provideServiceEffect(
          RunnersService,
          testLayer.pipe(Layer.fresh, Layer.build, Effect.map(Context.get(RunnersService)))
        )
      );

      expect(error.message).toBe(
        "Refusing to bake while bun.lock, .bun-version, or .bun-linux-x64.sha256 has uncommitted changes."
      );
      expect(A.some(spawnArgv(spawner), A.contains("aws"))).toBe(false);
    })
  );

  it("renders a strict, secret-free user-data script", () => {
    const script = makeBakeScriptForTesting(
      BakeLocalInputs.make({
        repoRoot: "/repo",
        lockfileSha256: digest,
        bunArchiveSha256: bunArchiveDigest,
        bunVersion: "1.3.14",
        gitRevision: "0123456789abcdef0123456789abcdef01234567",
      })
    );
    expect(script).toContain("set -euo pipefail");
    expect(script).toContain("exec >> /dev/console 2>&1");
    expect(script).toContain("BEEP_RUNNERS_BAKE_FAILED line ${LINENO}: ${BASH_COMMAND}");
    expect(script).toContain("shutdown -P +350");
    expect(script).toContain("dnf install -y git unzip zip jq docker libicu");
    expect(script).toContain("https://github.com/oven-sh/bun/releases/download/bun-v1.3.14/bun-linux-x64.zip");
    expect(script).toContain(
      "951ee2aee855f08595aeec6225226a298d3fea83a3dcd6465c09cbccdf7e848f' /tmp/bun-linux-x64.zip"
    );
    expect(script).toContain("sha256sum --check --strict -");
    expect(O.getOrElse(constant(-1))(Str.indexOf("sha256sum --check --strict -")(script))).toBeLessThan(
      O.getOrElse(constant(-1))(Str.indexOf("install -o root -g root -m 0755")(script))
    );
    expect(script).not.toContain("bun.sh/install");
    expect(script).toContain("/tmp/bun-linux-x64/bun-linux-x64/bun /usr/local/bin/bun");
    expect(script).not.toContain("/tmp/bun-linux-x64/bun-linux-x64/bun /home/ec2-user/.bun/bin/bun");
    // The release zip ships only the bun binary. Both entrypoints must stay
    // root-owned and execute before the bake stamps the verified toolchain.
    expect(script).toContain("ln -sfn bun /usr/local/bin/bunx");
    expect(script).toContain("chown -h root:root /usr/local/bin/bunx");
    expect(script).toContain("/usr/local/bin/bunx --version");
    expect(O.getOrElse(constant(-1))(Str.indexOf("ln -sfn bun /usr/local/bin/bunx")(script))).toBeLessThan(
      O.getOrElse(constant(-1))(Str.indexOf("git clone --filter=blob:none")(script))
    );
    expect(script).not.toContain("bun install --cwd");
    expect(script).toContain("git -C /tmp/beep-effect checkout --detach 0123456789abcdef0123456789abcdef01234567");
    expect(script).toContain(`= "${digest}"`);
    expect(script).toContain(`'1.3.14' > /etc/beep-ci/bun-version`);
    expect(script).toContain(`'${bunArchiveDigest}' > /etc/beep-ci/bun-archive.sha256`);
    expect(script).toContain('bun_binary_sha256="$(sha256sum /usr/local/bin/bun');
    expect(script).toContain('"${bun_binary_sha256}" > /etc/beep-ci/bun-binary.sha256');
    expect(script).not.toContain("bun-install-cache");
    expect(script).toContain("install -o root -g root -m 0444 /dev/null /etc/beep-ci/baked-runner");
    expect(script).toContain("/home/ec2-user/.bun/bin /home/ec2-user/.bun/install/cache");
    // AL2023's cloud-init lacks the newer --machine-id flag; the reset is
    // explicit so first boot regenerates a fresh machine identity.
    expect(script).toContain("cloud-init clean --logs\n");
    expect(script).toContain("truncate -s 0 /etc/machine-id");
    expect(script).toContain("rm -f /var/lib/dbus/machine-id");
    expect(script).toContain("rm -rf /var/lib/cloud/instances/* /var/log/cloud-init*.log");
    expect(script).toContain("BEEP_RUNNERS_BAKE_COMPLETE");
    expect(script).toContain("trap - EXIT");
    expect(script).not.toContain("AWS_SECRET_ACCESS_KEY");
    expect(script).not.toContain("AWS_SESSION_TOKEN");
  });

  it.layer(PlatformLayer, { timeout: "10 seconds" })((it) => {
    it.effect("keeps the cloud bootstrap on pinned archives and anchored signature status", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const repoRoot = yield* findRepoRoot();
        const caller = yield* fs.readFileString(path.join(repoRoot, ".cursor", "install.sh"));
        const script = yield* fs.readFileString(path.join(repoRoot, "scripts", "cloud", "bootstrap.sh"));
        // The download worker is bootstrap.sh's own `--fetch-worker` mode.
        const worker = O.getOrElse(A.get(Str.split(script, "\nfetch_worker() {\n"), 1), constant(""));

        expect(caller).toContain('BEEP_CLOUD_VENDOR=cursor exec bash "${REPO_ROOT}/scripts/cloud/bootstrap.sh"');
        expect(script).not.toContain("https://bun.sh/install");
        expect(worker).not.toContain("https://bun.sh/install");
        expect(worker).not.toBe("");
        expect(script).toContain(
          'bash "${REPO_ROOT}/scripts/cloud/bootstrap.sh" --fetch-worker bun "${run_dir}" "${BUN_VERSION}"'
        );
        expect(worker).toContain(
          "https://github.com/oven-sh/bun/releases/download/bun-v${BUN_VERSION}/bun-linux-x64.zip"
        );
        expect(worker).toContain(".bun-linux-x64.sha256");
        expect(worker).toContain("sha256sum --check --strict -");
        expect(worker).toContain('unzip -oq "${archive}"');
        expect(O.getOrElse(constant(-1))(Str.indexOf("sha256sum --check --strict -")(worker))).toBeLessThan(
          O.getOrElse(constant(-1))(Str.indexOf('unzip -oq "${archive}"')(worker))
        );
        expect(script).toContain('wait "${pid}" || worker_status=$?');
        expect(script).toContain("bun) bun_failed=1 ;;");
        expect(O.getOrElse(constant(-1))(Str.indexOf('wait "${pid}" || worker_status=$?')(script))).toBeLessThan(
          O.getOrElse(constant(-1))(Str.indexOf('install -m 0755 "${run_dir}/bun/bun-linux-x64/bun"')(script))
        );
        expect(worker).toContain('grep -q "^\\[GNUPG:\\] VALIDSIG ${OP_GPG_FINGERPRINT} "');
        expect(worker).not.toContain('grep -q "VALIDSIG ${OP_GPG_FINGERPRINT}"');
      })
    );
  });

  it.layer(PlatformLayer, { timeout: "10 seconds" })((it) => {
    it.effect("fails closed when the optional op work directory cannot be allocated", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const repoRoot = yield* findRepoRoot();
        const fixtureRoot = yield* fs.makeTempDirectoryScoped({ prefix: "cursor-install-mktemp-failure-" });
        const fakeBin = path.join(fixtureRoot, "bin");
        const home = path.join(fixtureRoot, "home");
        const curlCapture = path.join(fixtureRoot, "curl-called");
        yield* fs.makeDirectory(fakeBin, { recursive: true });
        yield* fs.makeDirectory(home, { recursive: true });
        const writeExecutable = Effect.fnUntraced(function* (name: string, source: string) {
          const filePath = path.join(fakeBin, name);
          yield* fs.writeFileString(filePath, source);
          yield* fs.chmod(filePath, 0o755);
        });
        const readFileString9 = yield* fs.readFileString(path.join(repoRoot, ".bun-version"));
        const bunVersion = Str.trim(readFileString9);
        yield* writeExecutable(
          "bun",
          `#!/bin/sh\n[ "$1" = "--version" ] && { printf '%s\\n' '${bunVersion}'; exit 0; }\nexit 0\n`
        );
        yield* writeExecutable("portless", "#!/bin/sh\nexit 0\n");
        yield* writeExecutable("sudo", "#!/bin/sh\nexit 0\n");
        yield* writeExecutable("mktemp", "#!/bin/sh\nexit 1\n");
        yield* writeExecutable("curl", `#!/bin/sh\nprintf 'called\\n' > '${curlCapture}'\nexit 1\n`);

        const result = Bun.spawnSync(["bash", path.join(repoRoot, ".cursor/install.sh")], {
          cwd: repoRoot,
          env: {
            HOME: home,
            // Keep an inherited host nvm installation out of this allocation-failure fixture.
            NVM_DIR: path.join(home, ".nvm"),
            PATH: `${fakeBin}:/usr/bin:/bin`,
            XDG_CACHE_HOME: path.join(fixtureRoot, "cache"),
          },
          stderr: "pipe",
          stdout: "pipe",
        });

        expect(result.exitCode).not.toBe(0);
        const exists10 = yield* fs.exists(curlCapture);
        expect(exists10).toBe(false);
      })
    );
  });

  it.layer(PlatformLayer, { timeout: "10 seconds" })((it) => {
    it.effect(
      "authenticates baked Bun and discards inherited dependency caches",
      Effect.fnUntraced(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const repoRoot = yield* findRepoRoot();
        const action = yield* fs.readFileString(path.join(repoRoot, ".github/actions/setup-monorepo-ci/action.yml"));

        expect(action).toContain('rm -rf -- "${HOME:?}/.bun/install/cache"');
        expect(action).toContain("sha256sum /usr/local/bin/bun");
        expect(action).not.toContain("bun-install-cache");
        expect(action).toContain('[ "$bun_owner_mode" = "0:0:755" ]');
        expect(action).toContain('[ "$bunx_target" = "bun" ]');
        expect(action).toContain('echo "/usr/local/bin" >> "$GITHUB_PATH"');
        expect(action).not.toContain('echo "$HOME/.bun/bin" >> "$GITHUB_PATH"');

        expect(action).toContain('[ "$baked_binary" = "$installed_binary" ]');
        expect(action).toContain('[ "$baked_lock" = "$checkout_lock" ]');
        expect(action).toContain('[ "$baked_bun" = "$checkout_bun" ]');
        expect(action).toContain('[ "$baked_archive" = "$checkout_archive" ]');
        expect(action).toContain("bun install --frozen-lockfile");
      })
    );

    it.effect(
      "installs without either file clone, which waits on the disk for every file of a patched package on XFS",
      Effect.fnUntraced(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const repoRoot = yield* findRepoRoot();
        const action = yield* fs.readFileString(path.join(repoRoot, ".github/actions/setup-monorepo-ci/action.yml"));
        const [, install = ""] = Str.split(action, "- name: Install dependencies");
        const [step] = Str.split(install, "- name: ");

        expect(step).toContain('BUN_CONFIG_DISABLE_ioctl_ficlonerange: "1"');
        expect(step).toContain('BUN_CONFIG_DISABLE_COPY_FILE_RANGE: "1"');
        expect(step).toContain("bun install --frozen-lockfile");
      })
    );
  });
});
