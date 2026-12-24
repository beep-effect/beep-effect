import { ScriptedSpawner } from "@beep/commands/ScriptedSpawner";
import { Git } from "@beep/git/Git";
import { YeetCommandError, yeetCommand, yeetMonitorCommandRoute } from "@beep/repo-cli/commands/Yeet";
import { CommandJsonOutput, printCommandJson } from "@beep/repo-cli/test/Cli";
import { QualityTaskLaneRun, QualityTaskLaneRunReport } from "@beep/repo-cli/test/Quality";
import {
  ComputeProfileProbe,
  MemoryStats,
  makeComputeProfileProbe,
  provideRuntimeRootForTesting,
  QualitySchedulerLive,
  RepoPlanStep,
  RepoRunPlan,
  RuntimeRootChoice,
  YeetAdmissionLease,
} from "@beep/repo-cli/test/RepoRun";
import { UUID } from "@beep/repo-cli/test/SharedInternals";
import {
  attemptJournalPath,
  buildYeetRunPlanWithMode,
  decodeYeetAttemptJournalEvent,
  defaultYeetRunOptions,
  FINAL_CHECK_RECEIPT_DIR,
  FINAL_CHECK_SUBSET_RECEIPT_DIR,
  findLiveReadyMonitorJob,
  finishPublishWithPullRequestForTesting,
  InstalledTreesLockfileUnchanged,
  isLiveReadyMonitorJob,
  MONITOR_READY_SUBMIT_STEP_ID,
  PR_HEAVY_ADMISSION_LABEL_STEP_ID,
  ProofJobLauncher,
  ProofJobRecord,
  ProofJobRequest,
  ProofJobSubmitter,
  ProofJobUnit,
  proofLedgerPathForCheckout,
  RepoRunContext,
  requireOpenReadyProofForTesting,
  runArtifactPathForContext,
  runHostedProofPublishPhasesForTesting,
  runPlanExecutionForTesting,
  runPushFirstPublishPhasesForTesting,
  runStandardPublishPhasesForTesting,
  TurboForceReceipt,
  TurboForceShadowComputed,
  TurboPlanSnapshot,
  YeetAttemptJournalEvent,
  YeetAttemptStarted,
  YeetEnsuredPullRequest,
  YeetOpenReady,
  YeetPublishStackLayer,
  YeetRunPlanModeOptions,
  YeetStackPublishDecision,
  YeetVerdictJson,
} from "@beep/repo-cli/test/Yeet";
import { GitObjectId } from "@beep/schema/Conformance";
import { fcRuns } from "@beep/test-utils";
import { NodeCrypto, NodeServices } from "@effect/platform-node";
import { describe, expect, it } from "@effect/vitest";
import { assertInclude, assertNone, assertSome, assertTrue } from "@effect/vitest/utils";
import * as Arbitrary from "effect/Arbitrary";
import * as A from "effect/Array";
import * as Cause from "effect/Cause";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Console from "effect/Console";
import * as Command from "effect/cli/Command";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as FileSystem from "effect/FileSystem";
import { flow, pipe } from "effect/Function";
import * as Layer from "effect/Layer";
import * as Match from "effect/Match";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as Ref from "effect/Ref";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import * as TestClock from "effect/testing/TestClock";
import * as TestConsole from "effect/testing/TestConsole";
import { temporaryWorkingDirectory } from "./support/CommandTest.ts";
import { provideSpawner } from "./support/ScriptedProcess.ts";
import { githubCallLine, offlineGithubLayer, recordedGithub, restPullRequest } from "./support/YeetGithub.ts";
import type {
  YeetExecutedStep,
  YeetPrBodyRequest,
  YeetStackLayerDecision,
  YeetVerdictExtrasForTesting,
} from "@beep/repo-cli/test/Yeet";

const runYeetCommand = Command.runWith(yeetCommand, { version: "0.0.0" });

// Pinned compute profiles: a 7 GiB cgroup ceiling resolves to worker, an
// unconstrained 125 GiB host to workstation.
const WIRING_GIB = 1024 ** 3;
const profileProbeWithCeiling = (constrainedGib: number) =>
  makeComputeProfileProbe({
    constrainedMemoryBytes: () => constrainedGib * WIRING_GIB,
    totalMemoryBytes: () => 125 * WIRING_GIB,
    residentBytes: () => 0,
  });
const workerProfileProbe = profileProbeWithCeiling(7);
const workstationProfileProbe = profileProbeWithCeiling(0);
const WORKER_REDIRECT_PREFIX = "[yeet] compute-profile=worker: publish takes the yeet open posture";

const commandTestLayer = Layer.provideMerge(
  Git.layer,
  Layer.mergeAll(
    NodeServices.layer,
    NodeCrypto.layer,
    Layer.succeed(
      MemoryStats,
      MemoryStats.of({
        availableGib: Effect.succeed(50),
        totalGib: Effect.succeed(128),
        ceilingGib: Effect.succeed(128),
      })
    ),
    QualitySchedulerLive
  )
);

/**
 * Every subcommand name registered under `beep yeet`, flattened across the
 * subcommand groups the CLI builder produces.
 */
const subcommandNames: ReadonlyArray<string> = A.flatMap(yeetCommand.subcommands, (group) =>
  A.map(group.commands, (command) => command.name)
);

const findSubcommand = (name: string) =>
  A.findFirst(
    A.flatMap(yeetCommand.subcommands, (group) => group.commands),
    (command) => command.name === name
  );

// Compiled once at module scope: the plan fixtures and the plan render they are compared against.
const decodeFixture = S.decodeUnknownEffect(S.fromJsonString(S.Record(S.String, S.String)));
const decodePlan = S.decodeUnknownEffect(S.fromJsonString(RepoRunPlan));
const decodeAdmissionLease = S.decodeUnknownEffect(S.fromJsonString(YeetAdmissionLease));

const runFixtureGit = Effect.fn("YeetCommandWiringTest.runFixtureGit")(function* (
  repoRoot: string,
  args: ReadonlyArray<string>
) {
  const handle = yield* ChildProcess.make(
    "git",
    ["-c", "user.name=final-check", "-c", "user.email=final-check@example.test", "-c", "commit.gpgsign=false", ...args],
    { cwd: repoRoot, stdin: "ignore", stdout: "ignore", stderr: "ignore" }
  );
  const exitCode1 = yield* handle.exitCode;
  expect(exitCode1).toBe(0);
});

describe("yeet final-check command", () => {
  it.layer(commandTestLayer, { timeout: "60 seconds" })("in a scratch repository", (it) => {
    const commit = Effect.fnUntraced(function* (root: string, file: string, content: string, message: string) {
      const fs = yield* FileSystem.FileSystem;
      yield* fs.writeFileString(`${root}/${file}`, content);
      yield* runFixtureGit(root, ["add", file]);
      yield* runFixtureGit(root, ["commit", "-q", "-m", message]);
    });
    const finalCheck = (args: ReadonlyArray<string>) =>
      runYeetCommand(["final-check", ...args]).pipe(
        Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({})),
        Effect.provideService(ComputeProfileProbe, workstationProfileProbe)
      );

    it.effect(
      "plans, refuses a dirty tree, records skips, and fails on a red gate",
      Effect.fnUntraced(function* () {
        const fs = yield* FileSystem.FileSystem;
        const root = yield* temporaryWorkingDirectory;
        yield* runFixtureGit(root, ["init", "-q"]);
        yield* commit(root, ".gitignore", ".beep/\n", "ignore yeet state");
        yield* commit(root, "README.md", "base\n", "base");
        yield* commit(root, "README.md", "head\n", "head");

        yield* finalCheck(["--base", "HEAD~1", "--dry-run", "--skip", "coverage=hosted proves it"]);
        const logLines2 = yield* TestConsole.logLines;
        const planned = A.join(A.map(logLines2, String), "\n");
        assertInclude(planned, "final-check plan for");
        assertInclude(planned, "skip coverage: hosted proves it");
        assertInclude(planned, "expectation-rewrite: scan the diff's test files");
        assertInclude(planned, "scope probe unavailable; retaining standalone root sweeps");
        assertInclude(planned, "lint-policy: bunx oxlint . --config .oxlintrc.docs.json");
        assertInclude(planned, "lint-policy: bun run beep lint deprecated-apis --full");
        assertInclude(planned, "lint: bunx biome check --files-ignore-unknown=true --no-errors-on-unmatched README.md");

        expect((yield* finalCheck(["--gates", "heavy"]).pipe(Effect.flip)).message).toContain(
          "Unknown final-check gate(s): heavy"
        );

        yield* fs.writeFileString(`${root}/README.md`, "dirty\n");
        expect((yield* finalCheck(["--base", "HEAD~1"]).pipe(Effect.flip)).message).toContain(
          "the tree has uncommitted changes"
        );
        yield* runFixtureGit(root, ["checkout", "--", "README.md"]);
        yield* fs.writeFileString(`${root}/untracked.ts`, "export {};\n");
        expect((yield* finalCheck(["--base", "HEAD~1"]).pipe(Effect.flip)).message).toContain("untracked files");
        yield* fs.remove(`${root}/untracked.ts`);

        yield* finalCheck([
          "--base",
          "HEAD~1",
          "--gates",
          "expectation-rewrite,cheap-gates",
          "--skip",
          "cheap-gates=covered by publish",
        ]);
        // A subset run writes its own receipt under subsets/<head>/, never the head receipt.
        const receiptDir = yield* fs.readDirectory(`${root}/${FINAL_CHECK_RECEIPT_DIR}`);
        expect(receiptDir).toEqual(["subsets"]);
        const subsetDir = `${root}/${FINAL_CHECK_SUBSET_RECEIPT_DIR}`;
        const heads = yield* fs.readDirectory(subsetDir);
        expect(heads).toHaveLength(1);
        const receipts = yield* fs.readDirectory(`${subsetDir}/${heads[0]}`);
        expect(receipts).toHaveLength(1);
        const receipt = yield* fs.readFileString(`${subsetDir}/${heads[0]}/${receipts[0]}`);
        assertInclude(receipt, '"complete":false');
        assertInclude(receipt, '"verdict":"pass"');
        assertInclude(receipt, '"status":"skipped"');

        const red = yield* finalCheck(["--base", "HEAD~1", "--gates", "repo-sanity", "--fail-fast"]).pipe(Effect.flip);
        expect(red.message).toContain("yeet final-check failed: final-check:repo-sanity");
        const afterRed = yield* fs.readDirectory(`${subsetDir}/${heads[0]}`);
        expect(afterRed).toHaveLength(2);

        // A gate that edits a tracked file while it runs: the gates then saw bytes
        // the pinned head does not hold, so no receipt may be written.
        yield* commit(root, "package.json", '{"scripts":{"beep":"echo drift >> README.md"}}\n', "drifting gate");
        const moved = yield* finalCheck(["--base", "HEAD~1", "--gates", "repo-sanity"]).pipe(Effect.flip);
        expect(moved.message).toContain("the checkout changed while the gates ran");
        const headsAfterMove = yield* fs.readDirectory(subsetDir);
        expect(headsAfterMove).toEqual(heads);
        const receiptDirAfterMove = yield* fs.readDirectory(`${root}/${FINAL_CHECK_RECEIPT_DIR}`);
        expect(receiptDirAfterMove).toEqual(["subsets"]);
      })
    );

    it.effect(
      "plans full policy explicitly and retains affected-scope root guards",
      Effect.fnUntraced(function* () {
        const fs = yield* FileSystem.FileSystem;
        const root = yield* temporaryWorkingDirectory;
        yield* runFixtureGit(root, ["init", "-q"]);
        yield* commit(root, ".gitignore", ".beep/\n", "ignore yeet state");
        yield* fs.makeDirectory(`${root}/standards`, { recursive: true });
        yield* commit(
          root,
          "standards/lint-policy.sweeps.jsonc",
          '{"schemaVersion":"lint-policy-sweeps/v1","deprecatedApis":"oxlint"}\n',
          "sweep configuration"
        );
        yield* commit(root, "README.md", "head\n", "head");
        const before = yield* TestConsole.logLines;
        yield* finalCheck(["--base", "HEAD~1", "--gates", "lint-policy", "--dry-run"]);
        const after = yield* TestConsole.logLines;
        const planned = A.join(A.map(A.drop(after, A.length(before)), String), "\n");
        assertInclude(planned, "lint-policy: bun run beep lint policy --full --base");
        expect(planned).not.toContain("bunx oxlint");
        expect(planned).not.toContain("lint deprecated-apis --full");

        yield* commit(
          root,
          "standards/policy-tools.fingerprint.json",
          '{"schemaVersion":"policy-tools-fingerprint/v2","shared":[],"sharedTasks":[],"check":[],"entries":[]}\n',
          "readable seal"
        );
        yield* commit(root, "README.md", "source-only change\n", "source-only change");
        const affectedBefore = yield* TestConsole.logLines;
        yield* finalCheck(["--base", "HEAD~1", "--gates", "lint-policy", "--dry-run"]);
        const affectedAfter = yield* TestConsole.logLines;
        const affected = A.join(A.map(A.drop(affectedAfter, A.length(affectedBefore)), String), "\n");
        expect(affected).not.toContain("lint policy --full");
        assertInclude(affected, "lint-policy: bunx oxlint . --config .oxlintrc.docs.json");
        assertInclude(affected, "lint-policy: bun run beep lint deprecated-apis --full");
      })
    );

    it.effect(
      "plans a coverage gate whose affected scope is noop without its command",
      Effect.fnUntraced(function* () {
        const root = yield* temporaryWorkingDirectory;
        yield* runFixtureGit(root, ["init", "-q"]);
        yield* commit(root, ".gitignore", ".beep/\n", "ignore yeet state");
        yield* commit(root, "package.json", '{"name":"final-check-scratch","private":true}\n', "workspace root");
        yield* commit(root, "README.md", "head\n", "head");
        const before = yield* TestConsole.logLines;
        yield* finalCheck(["--base", "HEAD~1", "--gates", "coverage", "--dry-run"]);
        const after = yield* TestConsole.logLines;
        const planned = A.join(A.map(A.drop(after, A.length(before)), String), "\n");
        assertInclude(planned, "coverage: no affected packages (planner noop); nothing runs");
        expect(planned).not.toContain("bun run coverage --affected");
      })
    );
  });
});

describe("yeet merge-loop command wiring", () => {
  it.layer(commandTestLayer, { timeout: "30 seconds" })("foreground monitor", (it) => {
    it.effect(
      "reports a command error for foreground monitoring outside a repository",
      Effect.fnUntraced(function* () {
        const fs = yield* FileSystem.FileSystem;
        const originalCwd = process.cwd();
        const root = yield* fs.makeTempDirectoryScoped();
        yield* Effect.addFinalizer(() => Effect.sync(() => process.chdir(originalCwd)));
        yield* Effect.sync(() => process.chdir(root));
        yield* Effect.forEach(
          [["monitor", "--until-ready"], ["ready"], ["merge"], ["reply"], ["reply", "--init"], ["final-check"]],
          (args) =>
            runYeetCommand(args).pipe(
              Effect.result,
              Effect.tap((result) =>
                Effect.sync(() => {
                  expect(result._tag).toBe("Failure");
                  if (result._tag === "Failure") expect(result.failure).toMatchObject({ _tag: "YeetCommandError" });
                })
              ),
              Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({}))
            ),
          { concurrency: 1, discard: true }
        );
      })
    );

    it.effect(
      "writes the drafts file for reply --init, and only reads it for reply",
      Effect.fnUntraced(function* () {
        const fs = yield* FileSystem.FileSystem;
        const root = yield* temporaryWorkingDirectory;
        yield* runFixtureGit(root, ["init", "-q", "--initial-branch=feat/reply-init"]);
        yield* runFixtureGit(root, ["commit", "-q", "--allow-empty", "-m", "test: head"]);
        yield* runFixtureGit(root, ["remote", "add", "origin", "git@github.com:beep-effect/beep-effect.git"]);
        const github = recordedGithub((call) =>
          call.path === "{repo}/pulls"
            ? { body: [restPullRequest({ number: 558, head: { ref: "feat/reply-init", sha: "abc1234def" } })] }
            : undefined
        );
        const reply = (args: ReadonlyArray<string>) =>
          runYeetCommand(["reply", ...args]).pipe(
            Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({})),
            github.provide
          );

        const missing = yield* Effect.flip(reply([]));
        yield* reply(["--init"]);
        const written = yield* fs.readFileString(`${root}/.beep/yeet/reply-drafts.json`);

        expect(missing).toMatchObject({ _tag: "YeetCommandError" });
        assertInclude(missing.message, "No reply drafts at");
        assertInclude(written, "yeet-reply-drafts/v1");
        assertInclude(written, "558");
      })
    );
  });
  it.layer(commandTestLayer, { timeout: "30 seconds" })("fixture and status subcommands", (it) => {
    const commandFailure = (args: ReadonlyArray<string>) =>
      runYeetCommand(args).pipe(
        Effect.flip,
        Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({}))
      );

    it.effect(
      "routes fallow-feedback to its handler, which refuses an envelope directory outside the repository",
      Effect.fnUntraced(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const root = yield* fs.makeTempDirectoryScoped({ prefix: "yeet-fallow-feedback-command-" });
        const from = path.join(root, "fallow");
        const emit = path.join(root, "fallow-quality-issues.json");
        const commandFailure4 = yield* commandFailure([
          "fallow-feedback",
          "--advisory",
          "--from",
          from,
          "--emit",
          emit,
        ]);
        expect(commandFailure4).toMatchObject({
          _tag: "YeetCommandError",
          message: `Path "${from}" is not contained within the allowed Fallow feedback root.`,
        });
        const exists5 = yield* fs.exists(emit);
        expect(exists5).toBe(false);
      })
    );

    it.effect(
      "reports a command error for status outside a repository",
      Effect.fnUntraced(function* () {
        const fs = yield* FileSystem.FileSystem;
        const originalCwd = process.cwd();
        const root = yield* fs.makeTempDirectoryScoped({ prefix: "yeet-status-command-" });
        yield* Effect.addFinalizer(() => Effect.sync(() => process.chdir(originalCwd)));
        yield* Effect.sync(() => process.chdir(root));
        const commandFailure6 = yield* commandFailure(["status"]);
        expect(commandFailure6).toMatchObject({ _tag: "YeetCommandError" });
      })
    );
  });

  it.layer(commandTestLayer, { timeout: "30 seconds" })((it) => {
    it.effect("dispatches the top-level publish and repair planners", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const root = yield* temporaryWorkingDirectory;
        yield* fs.writeFileString(`${root}/bun.lock`, "");
        const argument1 = `${root}/package.json`;
        const value1 = yield* S.encodeUnknownEffect(FixturePackageJson)({
          name: "yeet-command-fixture",
          workspaces: [],
        });
        yield* fs.writeFileString(argument1, value1);
        const spawner = ScriptedSpawner.make((command, args) => {
          const line = A.join([command, ...args], " ");
          const responseFor = (responses: ReadonlyArray<readonly [string, string]>) =>
            A.findFirst(responses, ([argument]) => A.contains(args, argument)).pipe(O.map(([, output]) => output));
          const response = Match.value(command).pipe(
            Match.when("git", () =>
              responseFor([
                ["--abbrev-ref", "feat/yeet-command-wiring\n"],
                ["--show-toplevel", `${root}\n`],
                ["rev-parse", "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\n"],
                ["diff", ""],
                ["status", ""],
                ["worktree", ""],
                ["merge-base", ""],
              ])
            ),
            Match.when("gh", () =>
              responseFor([
                [
                  "view",
                  '{"number":1,"headRefName":"feat/yeet-command-wiring","state":"OPEN","headRefOid":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}',
                ],
              ])
            ),
            Match.orElse(() =>
              Str.includes("turbo")(line)
                ? responseFor([
                    ["--version", "2.5.0\n"],
                    ["ls", '{"packages":{"count":0,"items":[]}}'],
                    ["affected", '{"data":{"affectedTasks":{"length":0,"items":[]}}}'],
                  ])
                : O.none()
            )
          );
          return response.pipe(
            O.match({
              onNone: () => ({ exit: 1, stderr: `unexpected planner invocation: ${line}` }),
              onSome: (output) => ({ stdout: output }),
            })
          );
        });
        const linesOf = Effect.fn("YeetCommandWiringTest.linesOf")(function* (args: ReadonlyArray<string>) {
          const before = yield* TestConsole.logLines;
          const logged = A.length(before);
          yield* runYeetCommand(args);
          const after = yield* TestConsole.logLines;
          return A.drop(after, logged);
        });
        const isPlanLine = (line: unknown) =>
          line === "yeet plan" || (S.is(S.String)(line) && Str.startsWith("[yeet] sweep ")(line));
        yield* Effect.forEach(
          [
            ["--plan"],
            ["--plan", "--state-root", "/tmp/yeet-command-wiring-state"],
            ["monitor", "--plan", "--state-root", "/tmp/yeet-command-wiring-state"],
            ["open", "--plan"],
            ["repair", "--plan"],
            ["status", "--plan"],
            ["sweep", "--plan"],
            ["sweep"],
          ],
          Effect.fnUntraced(function* (args) {
            const lines = yield* linesOf(args);
            expect(A.some(lines, isPlanLine)).toBe(true);
          }),
          { discard: true, concurrency: 1 }
        ).pipe(
          Effect.provideServiceEffect(Git, Git.make),
          provideSpawner(spawner),
          Effect.provideService(ComputeProfileProbe, workstationProfileProbe)
        );
        yield* Effect.forEach(
          [
            { command: ["open"], flags: [], planned: "monitor:until-ready:submit" },
            { command: ["open"], flags: ["--monitor"], planned: "monitor:pr-checks:watch" },
            { command: ["open"], flags: ["--no-monitor"], planned: "" },
            { command: ["publish"], flags: [], planned: "monitor:until-ready:submit" },
            { command: ["publish"], flags: ["--monitor"], planned: "monitor:pr-checks:watch" },
            { command: ["publish"], flags: ["--no-monitor"], planned: "" },
            { command: [], flags: ["--no-monitor"], planned: "" },
          ],
          Effect.fnUntraced(function* ({ command, flags, planned }) {
            const lines = yield* linesOf([...command, "--plan", ...flags]);
            const text = A.join(A.map(lines, String), "\n");
            expect(text).toContain("publish:pr-create");
            expect(
              A.filter(["monitor:until-ready:submit", "monitor:pr-checks:watch"], (label) => Str.includes(label)(text))
            ).toEqual(A.filter([planned], Str.isNonEmpty));
          }),
          { discard: true, concurrency: 1 }
        ).pipe(
          Effect.provideServiceEffect(Git, Git.make),
          provideSpawner(spawner),
          Effect.provideService(ComputeProfileProbe, workstationProfileProbe)
        );
        // compute-profile-gate-routing P1: on a worker a plain publish takes the
        // yeet open posture, synthesizing a PR body unless --body-file names one.
        yield* fs.writeFileString(`${root}/worker-body.md`, "operator body\n");
        yield* Effect.forEach(
          [
            ["--plan", "--message", "feat: worker publish"],
            ["--plan", "--body-file", `${root}/worker-body.md`],
            ["--plan", "--force-local"],
            ["--plan", "--no-monitor"],
          ],
          Effect.fnUntraced(function* (args) {
            const lines = yield* linesOf(args);
            expect(Str.includes("monitor:until-ready:submit")(A.join(A.map(lines, String), "\n"))).toBe(
              !A.contains(args, "--no-monitor")
            );
            expect(A.some(lines, isPlanLine)).toBe(true);
            expect(A.some(lines, (line) => S.is(S.String)(line) && Str.startsWith(WORKER_REDIRECT_PREFIX)(line))).toBe(
              !A.contains(args, "--force-local")
            );
          }),
          { discard: true, concurrency: 1 }
        ).pipe(
          Effect.provideServiceEffect(Git, Git.make),
          provideSpawner(spawner),
          Effect.provideService(ComputeProfileProbe, workerProfileProbe)
        );
      }).pipe(
        Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({})),
        Effect.provideServiceEffect(Console.Console, TestConsole.make)
      )
    );
  });

  it.each(["sweep", "merge", "reply", "open"])("registers the %s subcommand", (name) => {
    expect(subcommandNames).toContain(name);
  });

  it.each(["sweep", "merge", "reply", "open"])("describes the %s subcommand in help output", (name) => {
    const command = findSubcommand(name);
    expect(command._tag).toBe("Some");
    expect(command._tag === "Some" ? command.value.description : undefined).toEqual(expect.any(String));
  });

  it("keeps the pre-existing subcommands registered", () => {
    expect(subcommandNames).toEqual(
      expect.arrayContaining(["verify", "repair", "publish", "monitor", "closeout", "status", "resume"])
    );
  });
});

describe("yeet publish plan wiring", () => {
  // Dispatching `yeet --plan` against the live checkout only reaches the publish
  // planner when the checkout happens to sit on a feature branch: on `main` and
  // on the detached HEAD hosted runners check out, the PR-branch-only guard
  // refuses first. That made one plan step executable locally and unreachable
  // hosted, and the row minted from the local measurement turned `main` red.
  // Planning from a fixed context reaches it on every checkout.
  const planContext = RepoRunContext.make({
    base: "origin/main",
    branch: "feat/yeet-command-wiring",
    cwd: "/repo",
    head: "HEAD",
    originalArgv: [],
    packetDir: ".beep/yeet",
    repoRoot: "/repo",
    turbo: TurboPlanSnapshot.make({ graphHealthStatus: "ok", graphHealthWarnings: [], tasks: [] }),
  });
  const publishPlanArgs = (options: { readonly amend: boolean; readonly noEdit: boolean }): ReadonlyArray<string> =>
    pipe(
      buildYeetRunPlanWithMode(
        planContext,
        O.none(),
        YeetRunPlanModeOptions.make({
          amend: options.amend,
          mode: "publish",
          monitor: false,
          noEdit: options.noEdit,
          pushOnly: false,
          tier: "full",
        })
      ).steps,
      A.findFirst((step) => step.id === "commit:01-git-commit"),
      O.map((step) => step.args),
      O.getOrElse(() => A.empty<string>())
    );

  it("plans the commit step with the required-message placeholder", () => {
    expect(publishPlanArgs({ amend: false, noEdit: false })).toEqual([
      "commit",
      "-m",
      "<required-conventional-commit-message>",
    ]);
  });

  it("plans the amended commit step with the same placeholder", () => {
    expect(publishPlanArgs({ amend: true, noEdit: false })).toEqual([
      "commit",
      "--amend",
      "-m",
      "<required-conventional-commit-message>",
    ]);
    expect(publishPlanArgs({ amend: true, noEdit: true })).toEqual(["commit", "--amend", "--no-edit"]);
  });
});

it.layer(commandTestLayer, { timeout: "30 seconds" })("yeet push-first publish plan wiring", (it) => {
  const planContext = RepoRunContext.make({
    base: "origin/main",
    branch: "feat/yeet-command-wiring",
    cwd: "/repo",
    head: "HEAD",
    originalArgv: [],
    packetDir: ".beep/yeet",
    repoRoot: "/repo",
    turbo: TurboPlanSnapshot.make({ graphHealthStatus: "ok", graphHealthWarnings: [], tasks: [] }),
  });
  // The plan reads two ambient overrides; pin them so the fixture compares the
  // planner, not the shell it ran in.
  const withPlanEnv = <Out>(use: () => Out): Out => {
    const names = ["BEEP_YEET_LANE_PROOF_MODE", "BEEP_YEET_PUSH_REFSPEC"] as const;
    const previous = A.map(names, (name) => [name, Bun.env[name]] as const);
    for (const name of names) delete Bun.env[name];
    try {
      return use();
    } finally {
      for (const [name, value] of previous) {
        if (value === undefined) delete Bun.env[name];
        else Bun.env[name] = value;
      }
    }
  };
  const publishPlan = (options: {
    readonly mode?: "publish" | "verify";
    readonly monitor?: boolean;
    readonly pr: boolean;
    readonly proveFirst?: boolean;
    readonly pushOnly?: boolean;
  }) =>
    withPlanEnv(() =>
      buildYeetRunPlanWithMode(
        planContext,
        O.some("feat(repo-cli): example"),
        YeetRunPlanModeOptions.make({
          amend: false,
          mode: options.mode ?? "publish",
          monitor: options.monitor ?? false,
          noEdit: false,
          pr: options.pr,
          proveFirst: options.proveFirst ?? false,
          pushOnly: options.pushOnly ?? false,
          tier: "full",
        })
      )
    );
  const stepIds = (plan: RepoRunPlan): ReadonlyArray<string> => A.map(plan.steps, (step) => step.id);
  const withoutWaves = (plan: RepoRunPlan): RepoRunPlan =>
    RepoRunPlan.make({
      context: plan.context,
      steps: A.map(plan.steps, ({ waves: _waves, ...step }) => RepoPlanStep.make(step)),
    });
  const printedPlan = Effect.fn("printedPlan")(function* (plan: RepoRunPlan) {
    const chunks: Array<string> = [];
    yield* printCommandJson(plan).pipe(
      Effect.provideService(CommandJsonOutput, (text) => Effect.sync(() => void chunks.push(text)))
    );
    return A.join(chunks, "");
  });

  it.effect.prop(
    "printed plans preserve schema-generated context and ordered command data",
    [Arbitrary.schema(RepoRunPlan)],
    Effect.fnUntraced(function* ([plan]) {
      const printedPlan9 = yield* printedPlan(plan);
      const decoded = yield* decodePlan(printedPlan9);
      const stepsWithoutEnvironment = (value: RepoRunPlan) =>
        A.map(value.steps, ({ env: _env, ...step }) => RepoPlanStep.make(step));
      return (
        S.toEquivalence(RepoRunContext)(decoded.context, plan.context) &&
        S.toEquivalence(S.Array(RepoPlanStep))(stepsWithoutEnvironment(decoded), stepsWithoutEnvironment(plan))
      );
    }),
    { arbitrary: fcRuns(25) }
  );

  it("plans the default publish as cheap-gates, preflight, push, draft PR, label, stamp, detached monitor", () => {
    expect(stepIds(publishPlan({ pr: true }))).toEqual([
      "advisory:01-fallow-feedback",
      "commit:01-git-commit",
      "full:00-cheap-gates",
      "publish:00-head-install-preflight",
      "publish:01-git-push",
      "publish:02-pr-create",
      PR_HEAVY_ADMISSION_LABEL_STEP_ID,
      "publish:03-pr-provenance-stamp",
      MONITOR_READY_SUBMIT_STEP_ID,
    ]);
    // Cheap gates acquire admission at execution time; no full proof or CI parity is planned.
    expect(stepIds(publishPlan({ pr: true }))).not.toContain("full:01-pre-push");
    expect(stepIds(publishPlan({ pr: true }))).not.toContain("full:02-ci-parity");
  });

  it("gates an unverified merge-only push with cheap gates and preflight and records no commit step", () => {
    const plan = publishPlan({ pr: false, pushOnly: true });
    expect(stepIds(plan)).toEqual(["full:00-cheap-gates", "publish:00-head-install-preflight", "publish:01-git-push"]);
    const push = A.findFirst(plan.steps, (step) => step.id === "publish:01-git-push");
    assertSome(
      O.map(push, (step) => step.env?.BEEP_YEET_REUSE_PRE_PUSH_PROOF),
      undefined
    );
  });

  it("plans --no-pr as a bare push with no pull request or monitor steps", () => {
    expect(stepIds(publishPlan({ pr: false }))).toEqual([
      "advisory:01-fallow-feedback",
      "commit:01-git-commit",
      "full:00-cheap-gates",
      "publish:00-head-install-preflight",
      "publish:01-git-push",
    ]);
  });

  it("replaces the detached submit with the attached watch under --monitor", () => {
    const ids = stepIds(publishPlan({ monitor: true, pr: true }));
    expect(ids).not.toContain(MONITOR_READY_SUBMIT_STEP_ID);
    expect(A.takeRight(ids, 2)).toEqual(["monitor:01-pr-context", "monitor:02-pr-checks-watch"]);
  });

  it.effect("reproduces the pre-push-first plan byte-for-byte under --prove-first", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const fixturePath = yield* path.fromFileUrl(
        new URL("./fixtures/yeet-publish-plan/prove-first-plans.json", import.meta.url)
      );
      const readFileString10 = yield* fs.readFileString(fixturePath);
      const fixtures = yield* decodeFixture(readFileString10);
      const verifyPlan = publishPlan({ mode: "verify", pr: false });
      // Only the PR-less plan is byte-identical: with a pull request every
      // publish path now shares the draft-label-monitor tail (D4, D7).
      for (const [name, options] of [["no-pr", { pr: false }]] as const) {
        const expected = yield* decodePlan(fixtures[name]);
        const actual = publishPlan({ ...options, proveFirst: true });
        // Byte equality of the `--plan --json` render. The fixture was captured
        // from the pre-change default; lane waves are compared against the
        // current verify plan instead, so a lane added to the catalog later
        // moves both and does not stale this fixture.
        const printedPlan11 = yield* printedPlan(withoutWaves(actual));
        const expectation1 = expect(printedPlan11);
        const printedPlan2 = yield* printedPlan(withoutWaves(expected));
        expectation1.toBe(printedPlan2);
        for (const step of A.filter(actual.steps, (candidate) => candidate.waves !== undefined)) {
          const twin = A.findFirst(verifyPlan.steps, (candidate) => candidate.id === step.id);
          assertSome(
            O.map(twin, (candidate) => candidate.waves),
            step.waves
          );
        }
      }
    })
  );

  it("gives --prove-first and --push-only the same ready create, label, stamp, and detached monitor tail", () => {
    const tail = [
      "publish:02-pr-create",
      PR_HEAVY_ADMISSION_LABEL_STEP_ID,
      "publish:03-pr-provenance-stamp",
      MONITOR_READY_SUBMIT_STEP_ID,
    ];
    expect(A.takeRight(stepIds(publishPlan({ pr: true, proveFirst: true })), 4)).toEqual(tail);
    expect(A.takeRight(stepIds(publishPlan({ pr: true, pushOnly: true })), 4)).toEqual(tail);
    const proveFirst = publishPlan({ pr: true, proveFirst: true });
    assertSome(
      O.map(
        A.findFirst(proveFirst.steps, (step) => step.id === "publish:02-pr-create"),
        (step) => A.contains(step.args, "--draft")
      ),
      false
    );
    expect(stepIds(proveFirst)).toContain("full:01-pre-push");
  });

  it.effect("parses --no-pr and --prove-first, and rejects the removed --fast and --start-pr-early", () =>
    Effect.gen(function* () {
      // `--detach --plan` is refused by the handler after parsing, so reaching
      // that refusal proves the flags before it parsed.
      for (const flag of ["--no-pr", "--prove-first"]) {
        const pipe12 = yield* runYeetCommand(["publish", flag, "--detach", "--plan"]).pipe(Effect.flip);
        expect(pipe12).toMatchObject({
          _tag: "YeetCommandError",
          message: "--detach cannot be combined with --plan.",
        });
      }
      for (const flag of ["--fast", "--start-pr-early"]) {
        const error = yield* runYeetCommand(["publish", flag, "--detach", "--plan"]).pipe(Effect.flip);
        expect(error._tag).not.toBe("YeetCommandError");
      }
    })
  );

  it("registers the ready subcommand", () => {
    expect(subcommandNames).toContain("ready");
    assertTrue(O.exists(findSubcommand("ready"), (command) => typeof command.description === "string"));
  });
});

it.layer(commandTestLayer, { timeout: "30 seconds" })("cheap-gates admission", (it) => {
  for (const [mode, expectedMessage] of [
    ["publish", "cheap-gates failed"],
    ["verify", "proof failed"],
    ["repair", "feedback phase failed"],
  ] as const) {
    it.effect(
      `${mode} holds weighted admission during cheap gates and releases it on failure`,
      Effect.fnUntraced(function* () {
        const fs = yield* FileSystem.FileSystem;
        const root = yield* fs.makeTempDirectoryScoped({ prefix: "yeet-push-first-" });
        const context = RepoRunContext.make({
          base: "origin/main",
          branch: "feat/push-first",
          cwd: root,
          head: "HEAD",
          originalArgv: [],
          packetDir: ".beep/yeet",
          repoRoot: root,
          turbo: TurboPlanSnapshot.make({ graphHealthStatus: "ok", graphHealthWarnings: [], tasks: [] }),
        });
        const step = (id: string, phase: RepoPlanStep["phase"], source: string) =>
          RepoPlanStep.make({
            id,
            label: id,
            phase,
            command: "bun",
            args: ["--eval", source],
            cwd: root,
            scope: "repo",
            mutability: "readonly",
            resume: "never",
          });
        const path = yield* Path.Path;
        const runtimeDir = path.join(root, "runtime");
        const leases = path.join(runtimeDir, "beep", "admit", "leases");
        const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
        for (const args of [
          ["init", "--initial-branch=main", root],
          [
            "-C",
            root,
            "-c",
            "user.name=Wiring Test",
            "-c",
            "user.email=wiring@example.invalid",
            "-c",
            "core.hooksPath=/dev/null",
            "commit",
            "--allow-empty",
            "-m",
            "test: fixture",
          ],
          ["-C", root, "remote", "add", "origin", "https://example.invalid/push-first.git"],
        ]) {
          const exitCode13 = yield* spawner.exitCode(ChildProcess.make("git", args));
          expect(exitCode13).toBe(0);
        }
        const gate = RepoPlanStep.make({
          ...step(
            mode === "repair" ? "feedback:00-cheap-gates" : "full:00-cheap-gates",
            mode === "repair" ? "feedback" : "full",
            `
          import { readdir } from "node:fs/promises";
          const [lease] = await readdir(process.env.TEST_ADMISSION_LEASES);
          await Bun.write("observed-lease.json", Bun.file(process.env.TEST_ADMISSION_LEASES + "/" + lease));
          await Bun.write("observed-report-env.json", JSON.stringify({
            path: process.env.BEEP_YEET_INNER_LANE_REPORT_PATH ?? null,
            parent: process.env.BEEP_YEET_INNER_LANE_PARENT_ID ?? null,
          }));
          console.log("fallow: 1 unused export"); process.exitCode = 23;
        `
          ),
          env: { TEST_ADMISSION_LEASES: leases },
        });
        const push = step("publish:01-git-push", "publish", 'console.log("must not push")');
        const create = step("publish:02-pr-create", "publish", 'console.log("must not open a PR")');
        const submit = step(MONITOR_READY_SUBMIT_STEP_ID, "monitor", 'console.log("must not submit")');
        const plan = RepoRunPlan.make({ context, steps: [gate, push, create, submit] });
        const recorder = yield* Ref.make<ReadonlyArray<YeetExecutedStep>>([]);
        const extras = yield* Ref.make<YeetVerdictExtrasForTesting>({
          baseFreshness: O.none(),
          mergeReady: O.none(),
          stash: O.none(),
          publishedHeadSha: O.none(),
          committedHeadSha: O.none(),
        });

        const execution =
          mode === "publish"
            ? runPushFirstPublishPhasesForTesting(
                plan,
                defaultYeetRunOptions({ message: "feat(repo-cli): push first", pr: true }),
                [gate],
                [push, create],
                [submit],
                recorder,
                extras,
                false
              )
            : runPlanExecutionForTesting(plan, defaultYeetRunOptions({ mode, tier: "cheap-gates" }), O.none());
        const error = yield* execution.pipe(
          provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
          Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
          TestClock.withLive,
          Effect.flip
        );

        const lease = yield* fs
          .readFileString(path.join(root, "observed-lease.json"))
          .pipe(Effect.flatMap(decodeAdmissionLease));
        if (mode !== "publish") {
          const reportEnv = yield* fs.readFileString(path.join(root, "observed-report-env.json"));
          expect(reportEnv).toContain("inner-lanes.ndjson");
          expect(reportEnv).toContain(gate.id);
        }
        expect(lease.kind).toBe("full-proof");
        expect(lease.weightTokens).toBe(3);
        expect(lease.priority).toBe(mode === "publish" ? "publish" : "verify");
        expect(lease.checkoutRoot).toBe(root);
        expect(lease.command).toContain("observed-lease.json");
        const readDirectory14 = yield* fs.readDirectory(leases);
        expect(readDirectory14).toEqual([]);
        const readDirectory15 = yield* fs.readDirectory(path.join(runtimeDir, "beep", "admit", "queue"));
        expect(readDirectory15).toEqual([]);
        expect(error.message).toContain(expectedMessage);
        if (mode === "publish") {
          expect(error.message).toContain("nothing was pushed");
          const got = yield* Ref.get(recorder);
          expect(A.map(got, (entry) => entry.step.id)).toEqual([gate.id]);
        }
      })
    );
  }
});

it.layer(commandTestLayer, { timeout: "30 seconds" })("yeet monitor command routing", (it) => {
  it.each([
    [true, true, true, false, "classic"],
    [false, true, false, false, "invalid-until-event"],
    [false, true, true, true, "invalid-until-event"],
    [false, false, true, false, "merge-loop"],
    [false, true, false, true, "watch"],
    [false, false, false, false, "classic"],
  ] as const)(
    "routes plan=%s untilEvent=%s untilMerged=%s watch=%s to %s",
    (plan, untilEvent, untilMerged, watch, route) => {
      expect(yeetMonitorCommandRoute({ plan, untilEvent, untilMerged, watch })).toBe(route);
    }
  );

  it.effect("rejects --until-event before hydrating a monitor when --watch is absent", () =>
    Effect.gen(function* () {
      const exit = yield* Effect.exit(runYeetCommand(["monitor", "--until-event"]));

      expect(exit._tag).toBe("Failure");
      expect(String(exit)).toContain("requires --watch");
    })
  );
});

describe("yeet inbox command wiring", () => {
  it("registers the inbox subcommand with its list, ack, and append children", () => {
    expect(subcommandNames).toContain("inbox");

    const inbox = findSubcommand("inbox");
    expect(inbox._tag).toBe("Some");
    const children =
      inbox._tag === "Some"
        ? A.flatMap(inbox.value.subcommands, (group) => A.map(group.commands, (command) => command.name))
        : [];
    expect(children).toEqual(expect.arrayContaining(["list", "ack", "append"]));
  });
});

it.layer(commandTestLayer, { timeout: "30 seconds" })("settle-timeout route legality", (it) => {
  it.each([
    { watch: false, untilMerged: false, expected: "invalid-settle-timeout" },
    { watch: true, untilMerged: false, expected: "watch" },
    { watch: false, untilMerged: true, expected: "merge-loop" },
  ])("routes $expected", ({ watch, untilMerged, expected }) => {
    expect(yeetMonitorCommandRoute({ plan: false, untilEvent: false, settleTimeout: "30m", watch, untilMerged })).toBe(
      expected
    );
  });
  it.effect("rejects a timeout on plain monitor before hydration", () =>
    Effect.gen(function* () {
      const failure = yield* Effect.flip(runYeetCommand(["monitor", "--settle-timeout", "30m"]));
      assertInclude(String(failure), "requires --until-merged, --until-ready, or --watch");
    })
  );
});

it.layer(commandTestLayer, { timeout: "30 seconds" })("monitor polling interval", (it) => {
  for (const flags of [[], ["--watch"], ["--detach"]])
    it.effect(`rejects an interval outside a status loop: ${flags}`, () =>
      Effect.gen(function* () {
        const failure = yield* Effect.flip(runYeetCommand(["monitor", "--poll-interval", "60s", ...flags]));
        expect(failure).toMatchObject({ message: "--poll-interval requires --until-ready or --until-merged." });
      })
    );
  for (const value of ["0s", "-1s", "Infinity", "invalid"])
    it.effect(`rejects invalid interval ${value} before detached submission`, () =>
      Effect.gen(function* () {
        const failure = yield* Effect.flip(
          runYeetCommand(["monitor", "--until-ready", `--poll-interval=${value}`, "--detach"])
        );
        expect(failure).toMatchObject({ message: "--poll-interval requires a positive finite duration." });
      })
    );
  for (const mode of ["--until-ready", "--until-merged"])
    it.effect(`accepts a positive interval before canonical detached submission: ${mode}`, () =>
      Effect.gen(function* () {
        const failure = yield* Effect.flip(
          runYeetCommand(["monitor", mode, "--poll-interval", "60s", "--detach", "--plan"])
        );
        expect(failure).toMatchObject({ message: "--detach cannot be combined with --plan." });
      })
    );
});

it.layer(commandTestLayer, { timeout: "30 seconds" })("until-ready route legality", (it) => {
  it.each([
    { untilMerged: false, untilEvent: false, watch: false, expected: "ready-loop" },
    { untilMerged: true, untilEvent: false, watch: false, expected: "invalid-until-ready" },
    { untilMerged: false, untilEvent: true, watch: false, expected: "invalid-until-ready" },
    { untilMerged: false, untilEvent: false, watch: true, expected: "invalid-until-ready" },
  ])("routes $expected", ({ expected, ...flags }) => {
    expect(yeetMonitorCommandRoute({ ...flags, untilReady: true, plan: false, settleTimeout: "30m" })).toBe(expected);
  });
  it.effect("rejects --until-ready --watch before hydration", () =>
    Effect.gen(function* () {
      const failure = yield* Effect.flip(runYeetCommand(["monitor", "--until-ready", "--watch"]));
      expect(failure).toMatchObject({ _tag: "CliReportedExit", exitCode: 1 });
    })
  );
});

it.layer(commandTestLayer, { timeout: "30 seconds" })("detached proof job command wiring", (it) => {
  it.effect(
    "rejects a runtime ceiling without detachment and malformed resume coordinates",
    Effect.fnUntraced(function* () {
      const pipe16 = yield* runYeetCommand(["verify", "--job-max-runtime", "30 seconds"]).pipe(Effect.flip);
      expect(pipe16).toMatchObject({
        message: "--job-max-runtime requires --detach.",
      });
      expect((yield* runYeetCommand(["resume", "invalid"]).pipe(Effect.flip))._tag).toBe("YeetCommandError");
    })
  );
  it("registers the complete job group and hides its finalizer", () => {
    const job = O.getOrThrow(findSubcommand("job"));
    const children = A.flatMap(job.subcommands, (group) => group.commands);
    expect(A.map(children, (command) => command.name)).toEqual([
      "list",
      "status",
      "wait",
      "logs",
      "cancel",
      "finalize",
    ]);
    expect(O.getOrThrow(A.findFirst(children, (command) => command.name === "finalize")).unlisted).toBe(true);
  });
  for (const name of ["verify", "publish", "closeout", "monitor", "repair"]) {
    it.effect(`registers --detach on ${name} and rejects --plan before planning`, () =>
      runYeetCommand([name, "--detach", "--plan"]).pipe(
        Effect.flip,
        Effect.tap((error) =>
          Effect.sync(() =>
            expect(error).toMatchObject({
              _tag: "YeetCommandError",
              message: "--detach cannot be combined with --plan.",
            })
          )
        )
      )
    );
  }
  it.effect("reaches the detached submit for --until-ready before any route legality", () =>
    runYeetCommand(["monitor", "--until-ready", "--detach", "--plan"]).pipe(
      Effect.flip,
      Effect.tap((error) =>
        Effect.sync(() =>
          expect(error).toMatchObject({ _tag: "YeetCommandError", message: "--detach cannot be combined with --plan." })
        )
      )
    )
  );
  for (const name of ["pre-push-hook", "plan-contract-check", "fallow-fixture-check"]) {
    it.effect(`rejects the retired ${name} subcommand`, () =>
      runYeetCommand([name]).pipe(
        Effect.flip,
        Effect.tap((error) => Effect.sync(() => expect(error._tag).not.toBe("YeetCommandError")))
      )
    );
  }
  for (const name of ["status"]) {
    it.effect(`does not accept --detach on ${name}`, () =>
      runYeetCommand([name, "--detach"]).pipe(
        Effect.flip,
        Effect.tap((error) => Effect.sync(() => expect(error._tag).not.toBe("YeetCommandError")))
      )
    );
  }
  it.layer(ConfigProvider.layer(ConfigProvider.fromUnknown({ BEEP_YEET_JOB_ID: "parent" })), { timeout: "30 seconds" })(
    "inside a job",
    (it) => {
      it.effect("rejects recursive detachment before reading git", () =>
        runYeetCommand(["verify", "--detach"]).pipe(
          Effect.flip,
          Effect.tap((error) =>
            Effect.sync(() =>
              expect(error).toMatchObject({ message: "Cannot recursively --detach inside a proof job." })
            )
          )
        )
      );
    }
  );
});

it.layer(commandTestLayer, { timeout: "30 seconds" })("attached monitor environment", (it) => {
  it.effect("dispatches an attached monitor without inheriting the parent proof job identity", () =>
    Effect.gen(function* () {
      const exit = yield* runYeetCommand(["monitor", "--until-ready"]).pipe(
        Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({})),
        // Own double: the test asserts this spawn defect; ScriptedSpawner scripts no defect outcome.
        Effect.provideService(
          ChildProcessSpawner.ChildProcessSpawner,
          ChildProcessSpawner.make(() => Effect.die("fixture-git-boundary"))
        ),
        Effect.exit
      );
      expect(exit._tag).toBe("Failure");
      if (exit._tag === "Failure") expect(Cause.pretty(exit.cause)).toContain("fixture-git-boundary");
    })
  );
});

// The publish tail builds the gh login once for the pull request and its label (W6); the
// seams below keep GitHub out of the path.
const publishTailLayer = Layer.merge(commandTestLayer, offlineGithubLayer);

it.layer(publishTailLayer, { timeout: "30 seconds" })("publish readiness-monitor reuse", (it) => {
  const monitorRequest = (branch: string) =>
    ProofJobRequest.make({
      mode: "monitor",
      argv: ["monitor", "--until-ready", "--json"],
      checkout: "/repo",
      branch,
      base: "origin/main",
      head: "0123456789abcdef0123456789abcdef01234567",
      forwardedEnvNames: [],
    });
  const jobRecord = (
    jobId: string,
    phase: ProofJobRecord["phase"],
    request: ProofJobRequest,
    prNumber: O.Option<number>,
    submittedAt: string
  ) =>
    ProofJobRecord.make({
      jobId,
      phase,
      submittedAt,
      request,
      submitter: ProofJobSubmitter.make({ pid: 4242, procStart: O.none(), cwd: "/repo", harness: O.none() }),
      unit: ProofJobUnit.make({
        unitName: `beep-proof-${jobId}.service`,
        slice: "agent-runs.slice",
        description: "beep-yeet-job",
        logPath: `/repo/.beep/yeet/jobs/${jobId}.log`,
        execStart: ["/opt/bun"],
        execStopPost: ["/opt/bun"],
        maxRuntimeSeconds: O.none(),
        invocationId: O.none(),
      }),
      runner: O.none(),
      outcome: O.none(),
      systemd: O.none(),
      terminationReason: O.none(),
      cancelRequestedAt: O.none(),
      prNumber,
    });
  const RUNNING_ID = "cc5d6bd3-1111-4aaa-8bbb-000000000001";
  const SUBMITTED_ID = "f8bdb3ac-2222-4aaa-8bbb-000000000002";
  const running = jobRecord(
    RUNNING_ID,
    "running",
    monitorRequest("feat/push-first"),
    O.some(1427),
    "2026-10-05T10:00:00.000Z"
  );
  const unboundSubmitted = jobRecord(
    SUBMITTED_ID,
    "submitted",
    monitorRequest("feat/push-first"),
    O.none(),
    "2026-10-05T11:00:00.000Z"
  );
  const finished = jobRecord(
    "aaaaaaaa-3333-4aaa-8bbb-000000000003",
    "finished",
    monitorRequest("feat/push-first"),
    O.some(1427),
    "2026-10-05T12:00:00.000Z"
  );
  const otherPr = jobRecord(
    "bbbbbbbb-4444-4aaa-8bbb-000000000004",
    "running",
    monitorRequest("feat/other"),
    O.some(99),
    "2026-10-05T13:00:00.000Z"
  );
  const verifyJob = ProofJobRecord.make({
    ...jobRecord(
      "cccccccc-5555-4aaa-8bbb-000000000005",
      "running",
      monitorRequest("feat/push-first"),
      O.none(),
      "2026-10-05T14:00:00.000Z"
    ),
    request: ProofJobRequest.make({ ...monitorRequest("feat/push-first"), mode: "verify", argv: ["verify"] }),
  });
  const target = { branch: "feat/push-first", prNumber: 1427 };

  it("selects only a live --until-ready monitor on this pull request or branch", () => {
    expect(isLiveReadyMonitorJob(running, target)).toBe(true);
    expect(isLiveReadyMonitorJob(unboundSubmitted, target)).toBe(true);
    expect(isLiveReadyMonitorJob(finished, target)).toBe(false);
    expect(isLiveReadyMonitorJob(otherPr, target)).toBe(false);
    expect(isLiveReadyMonitorJob(verifyJob, target)).toBe(false);
    expect(isLiveReadyMonitorJob(ProofJobRecord.make({ ...running, phase: "terminated" }), target)).toBe(false);
    // A cancel request means the job is about to stop polling: never reuse it.
    expect(
      isLiveReadyMonitorJob(
        ProofJobRecord.make({ ...running, cancelRequestedAt: O.some("2026-10-05T12:00:00.000Z") }),
        target
      )
    ).toBe(false);
    expect(isLiveReadyMonitorJob(ProofJobRecord.make({ ...unboundSubmitted, prNumber: O.some(99) }), target)).toBe(
      false
    );
    // Newest first, as the registry lists them: the most recent live monitor wins.
    assertSome(
      O.map(findLiveReadyMonitorJob([verifyJob, otherPr, finished, unboundSubmitted, running], target), (r) => r.jobId),
      unboundSubmitted.jobId
    );
    assertNone(findLiveReadyMonitorJob([verifyJob, otherPr, finished], target));
  });

  const tailFixture = Effect.fnUntraced(function* (root: string, submitSource: string) {
    const context = RepoRunContext.make({
      base: "origin/main",
      branch: "feat/push-first",
      cwd: root,
      head: "HEAD",
      originalArgv: [],
      packetDir: ".beep/yeet",
      repoRoot: root,
      turbo: TurboPlanSnapshot.make({ graphHealthStatus: "ok", graphHealthWarnings: [], tasks: [] }),
    });
    const submit = RepoPlanStep.make({
      id: MONITOR_READY_SUBMIT_STEP_ID,
      label: MONITOR_READY_SUBMIT_STEP_ID,
      phase: "monitor",
      command: "bun",
      args: ["--eval", submitSource],
      cwd: root,
      scope: "repo",
      mutability: "readonly",
      resume: "never",
    });
    const plan = RepoRunPlan.make({ context, steps: [submit] });
    const recorder = yield* Ref.make<ReadonlyArray<YeetExecutedStep>>([]);
    const extras = yield* Ref.make<YeetVerdictExtrasForTesting>({
      baseFreshness: O.none(),
      mergeReady: O.none(),
      stash: O.none(),
      publishedHeadSha: O.none(),
      committedHeadSha: O.none(),
    });
    const ensurePullRequest = () =>
      Effect.succeed(
        YeetEnsuredPullRequest.make({ number: 1427, url: O.some("https://github.com/o/r/pull/1427"), created: false })
      );
    return { plan, submit, recorder, extras, ensurePullRequest };
  });

  // Open ready at content-final (2026-11-13): a publish that would create a
  // ready pull request asks for the head's final-check receipt before it pushes.
  const readyCreate = (root: string, args: ReadonlyArray<string>) =>
    RepoPlanStep.make({
      id: "publish:02-pr-create",
      label: "publish:pr-create",
      phase: "publish",
      command: "gh",
      args: ["pr", "create", ...args],
      cwd: root,
      scope: "repo",
      mutability: "publish",
      resume: "never",
    });
  const openReadyHead = Str.repeat(40)("a");
  const refusingProof = (asked: Ref.Ref<ReadonlyArray<string>>, existing: O.Option<unknown>) => ({
    findOpen: () => Effect.succeed(existing),
    requireProof: (_context: RepoRunContext, headSha: string) =>
      Ref.update(asked, A.append(headSha)).pipe(
        Effect.andThen(
          Effect.fail(YeetCommandError.make({ message: "no final-check receipt for the head", exitCode: 1 }))
        )
      ),
    afterOpen: () => Effect.void,
  });

  it.effect(
    "refuses to push a branch whose pull request would open ready without the head's final-check receipt",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "yeet-open-ready-" });
      const fixture = yield* tailFixture(root, "process.exit(0)");
      const plan = RepoRunPlan.make({ context: fixture.plan.context, steps: [readyCreate(root, [])] });
      const asked = yield* Ref.make<ReadonlyArray<string>>([]);
      const error = yield* requireOpenReadyProofForTesting(
        plan,
        defaultYeetRunOptions({ pr: true }),
        openReadyHead
      ).pipe(Effect.provideService(YeetOpenReady, refusingProof(asked, O.none())), Effect.flip);
      expect(error.message).toBe("no final-check receipt for the head");
      const got = yield* Ref.get(asked);
      expect(got).toEqual([openReadyHead]);
    })
  );

  it.effect(
    "asks for no receipt on a --draft open, a --no-pr push, or a fix push to an open pull request",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "yeet-open-ready-skip-" });
      const fixture = yield* tailFixture(root, "process.exit(0)");
      const asked = yield* Ref.make<ReadonlyArray<string>>([]);
      const ready = RepoRunPlan.make({ context: fixture.plan.context, steps: [readyCreate(root, [])] });
      const draft = RepoRunPlan.make({ context: fixture.plan.context, steps: [readyCreate(root, ["--draft"])] });
      yield* requireOpenReadyProofForTesting(draft, defaultYeetRunOptions({ pr: true }), openReadyHead).pipe(
        Effect.provideService(YeetOpenReady, refusingProof(asked, O.none()))
      );
      yield* requireOpenReadyProofForTesting(ready, defaultYeetRunOptions({ pr: false }), openReadyHead).pipe(
        Effect.provideService(YeetOpenReady, refusingProof(asked, O.none()))
      );
      yield* requireOpenReadyProofForTesting(ready, defaultYeetRunOptions({ pr: true }), openReadyHead).pipe(
        Effect.provideService(YeetOpenReady, refusingProof(asked, O.some({ number: 1427 })))
      );
      const got = yield* Ref.get(asked);
      expect(got).toEqual([]);
    })
  );

  it.effect(
    "opens a --draft pull request without the heavy-admission label or the ready-open hooks",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "yeet-open-draft-" });
      const fixture = yield* tailFixture(root, 'console.log("merge-ready: yes")');
      // The `--draft` plan: a draft create and no label step.
      const plan = RepoRunPlan.make({
        context: fixture.plan.context,
        steps: [readyCreate(root, ["--draft"]), fixture.submit],
      });
      const opened = yield* Ref.make<ReadonlyArray<number>>([]);
      const result = yield* finishPublishWithPullRequestForTesting(
        plan,
        defaultYeetRunOptions({ message: "feat(repo-cli): draft", openAs: "draft", pr: true }),
        [fixture.submit],
        fixture.recorder,
        fixture.extras,
        false,
        {
          ensurePullRequest: () =>
            Effect.succeed(
              YeetEnsuredPullRequest.make({
                number: 1427,
                url: O.some("https://github.com/o/r/pull/1427"),
                created: true,
              })
            ),
          monitorSupport: Effect.succeed("unsupported"),
          listJobs: () => Effect.succeed([]),
        }
      ).pipe(
        Effect.provideService(YeetOpenReady, {
          requireProof: () => Effect.void,
          afterOpen: (_context, prNumber) => Ref.update(opened, A.append(prNumber)),
        })
      );
      expect(result.pushed).toBe(true);
      const entries = yield* Ref.get(fixture.recorder);
      // Only the monitor ran: no label lane was recorded, because none was planned.
      expect(A.map(entries, (entry) => entry.step.id)).toEqual([MONITOR_READY_SUBMIT_STEP_ID]);
      const got = yield* Ref.get(opened);
      expect(got).toEqual([]);
      const logs = yield* TestConsole.logLines;
      const text = A.join(A.map(logs, String), "\n");
      expect(text).toContain("draft #1427 runs the cheap hosted tier only");
      expect(text).toContain("https://github.com/o/r/pull/1427 (draft)");
    })
  );

  it.effect(
    "starts and looks up no monitor under --no-monitor, and hands that to the provenance record",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "yeet-open-no-monitor-" });
      const fixture = yield* tailFixture(root, "process.exit(1)");
      const requests = yield* Ref.make<ReadonlyArray<YeetPrBodyRequest>>([]);
      const loggedBefore = yield* TestConsole.logLines;
      const result = yield* finishPublishWithPullRequestForTesting(
        RepoRunPlan.make({ context: fixture.plan.context, steps: [readyCreate(root, ["--draft"])] }),
        defaultYeetRunOptions({ hostedProof: true, noMonitor: true, openAs: "draft", pr: true }),
        [],
        fixture.recorder,
        fixture.extras,
        true,
        {
          ensurePullRequest: (_context, _steps, _recorder, _message, bodyRequest) =>
            Ref.update(requests, A.appendAll(O.toArray(O.fromUndefinedOr(bodyRequest)))).pipe(
              Effect.as(
                YeetEnsuredPullRequest.make({
                  number: 1427,
                  url: O.some("https://github.com/o/r/pull/1427"),
                  created: true,
                })
              )
            ),
          listJobs: () => Effect.die("must not read the job registry"),
        }
      );
      expect(result.pushed).toBe(true);
      const entries = yield* Ref.get(fixture.recorder);
      expect(entries).toEqual([]);
      const asked = yield* Ref.get(requests);
      expect(asked).toHaveLength(1);
      assertSome(A.getUnsafe(asked, 0).monitor, "not-started");
      const logs = yield* TestConsole.logLines;
      const text = A.join(A.map(A.drop(logs, A.length(loggedBefore)), String), "\n");
      expect(text).toContain("https://github.com/o/r/pull/1427 (draft)");
      expect(text).toContain("no readiness monitor started (--no-monitor)");
      expect(text).not.toContain("Its readiness monitor");
    })
  );

  it.effect(
    "fails closed when no receipt reader is wired into a publish that opens ready",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "yeet-open-ready-unwired-" });
      const fixture = yield* tailFixture(root, "process.exit(0)");
      const plan = RepoRunPlan.make({ context: fixture.plan.context, steps: [readyCreate(root, [])] });
      const unwired = yield* YeetOpenReady;
      const error = yield* requireOpenReadyProofForTesting(
        plan,
        defaultYeetRunOptions({ pr: true }),
        openReadyHead
      ).pipe(Effect.provideService(YeetOpenReady, { ...unwired, findOpen: () => Effect.succeedNone }), Effect.flip);
      expect(error.message).toContain("refused to open the pull request ready");
      // The unwired follow-up does nothing: with no ready open there is no review round to record.
      yield* unwired.afterOpen(fixture.plan.context, 1427, openReadyHead);
    })
  );

  it.effect(
    "uses attached readiness monitoring when the user manager is unavailable",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "yeet-monitor-attached-" });
      const fixture = yield* tailFixture(root, 'console.log("merge-ready: yes")');
      const submit = RepoPlanStep.make({ ...fixture.submit, args: [...fixture.submit.args, "--", "--detach"] });
      const result = yield* finishPublishWithPullRequestForTesting(
        fixture.plan,
        defaultYeetRunOptions({ message: "fix(repo-cli): attached fallback", pr: true }),
        [submit],
        fixture.recorder,
        fixture.extras,
        false,
        {
          ensurePullRequest: fixture.ensurePullRequest,
          monitorSupport: Effect.succeed("unsupported"),
          listJobs: () => Effect.succeed([]),
        }
      );
      expect(result.pushed).toBe(true);
      const entries = yield* Ref.get(fixture.recorder);
      expect(entries).toHaveLength(1);
      const entry = O.getOrThrow(A.head(entries));
      expect(entry.step.args).not.toContain("--detach");
      expect(entry.step.verification).toBe("attached-until-ready-monitor");
      expect(entry.result.output).toContain("merge-ready: yes");
    })
  );

  it.effect(
    "does not report publish success when attached readiness monitoring exits with a wave",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "yeet-monitor-attached-wave-" });
      const fixture = yield* tailFixture(root, "process.exit(2)");
      const error = yield* finishPublishWithPullRequestForTesting(
        fixture.plan,
        defaultYeetRunOptions({ message: "fix(repo-cli): attached wave", pr: true }),
        [fixture.submit],
        fixture.recorder,
        fixture.extras,
        false,
        {
          ensurePullRequest: fixture.ensurePullRequest,
          monitorSupport: Effect.succeed("failed"),
          listJobs: () => Effect.succeed([]),
        }
      ).pipe(Effect.flip);
      expect(error.message).toContain("The branch is published; its attached monitor needs attention");
      const entries = yield* Ref.get(fixture.recorder);
      expect(A.map(entries, (entry) => entry.result.exitCode)).toContain(2);
    })
  );

  it.effect(
    "reuses the running monitor for the pull request instead of submitting a second job",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "yeet-monitor-reuse-" });
      const marker = `${root}/submitted.txt`;
      const fixture = yield* tailFixture(root, `require("node:fs").writeFileSync("${marker}", "x")`);
      const listed = yield* Ref.make(0);
      const result = yield* finishPublishWithPullRequestForTesting(
        fixture.plan,
        defaultYeetRunOptions({ message: "fix(repo-cli): second push", pr: true }),
        [fixture.submit],
        fixture.recorder,
        fixture.extras,
        false,
        {
          ensurePullRequest: fixture.ensurePullRequest,
          monitorSupport: Effect.succeed("active"),
          listJobs: () => Ref.update(listed, (n) => n + 1).pipe(Effect.as([finished, running])),
        }
      );
      expect(result.pushed).toBe(true);
      const got17 = yield* Ref.get(listed);
      expect(got17).toBe(1);
      const exists18 = yield* fs.exists(marker);
      expect(exists18).toBe(false);
      const entries = yield* Ref.get(fixture.recorder);
      expect(A.map(entries, (entry) => [entry.step.id, entry.status])).toEqual([
        [MONITOR_READY_SUBMIT_STEP_ID, "skipped"],
      ]);
      expect(A.map(entries, (entry) => entry.result.output)).toEqual([
        `skipped: readiness monitor job ${RUNNING_ID} is already running for this pull request`,
      ]);
    })
  );

  it.effect(
    "submits a new monitor when the recorded running monitor's runner process is gone",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "yeet-monitor-dead-runner-" });
      const marker = `${root}/submitted.txt`;
      const fixture = yield* tailFixture(root, `require("node:fs").writeFileSync("${marker}", "x")`);
      const probed = yield* Ref.make<ReadonlyArray<string>>([]);
      const result = yield* finishPublishWithPullRequestForTesting(
        fixture.plan,
        defaultYeetRunOptions({ message: "fix(repo-cli): second push", pr: true }),
        [fixture.submit],
        fixture.recorder,
        fixture.extras,
        false,
        {
          ensurePullRequest: fixture.ensurePullRequest,
          monitorSupport: Effect.succeed("active"),
          listJobs: () => Effect.succeed([finished, running]),
          runnerStatus: (record) =>
            Ref.update(probed, (ids) => [...ids, record.jobId]).pipe(Effect.as("dead" as const)),
        }
      );
      expect(result.pushed).toBe(true);
      const got19 = yield* Ref.get(probed);
      expect(got19).toEqual([RUNNING_ID]);
      // The stale record is not handed back: the submit step really ran.
      const exists20 = yield* fs.exists(marker);
      expect(exists20).toBe(true);
    })
  );

  it.effect(
    "submits a new monitor when the live monitor runs with other readiness flags",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "yeet-monitor-other-flags-" });
      const marker = `${root}/submitted.txt`;
      const fixture = yield* tailFixture(root, `require("node:fs").writeFileSync("${marker}", "x")`);
      // PERIL-02: publish keys reuse on its own readiness argv, so a monitor an
      // agent started with a longer settle timeout is not handed back.
      const longerSettle = ProofJobRecord.make({
        ...running,
        request: ProofJobRequest.make({
          ...running.request,
          argv: ["monitor", "--until-ready", "--settle-timeout", "2h"],
        }),
      });
      const result = yield* finishPublishWithPullRequestForTesting(
        fixture.plan,
        defaultYeetRunOptions({ message: "fix(repo-cli): second push", pr: true }),
        [fixture.submit],
        fixture.recorder,
        fixture.extras,
        false,
        {
          ensurePullRequest: fixture.ensurePullRequest,
          monitorSupport: Effect.succeed("active"),
          listJobs: () => Effect.succeed([longerSettle]),
        }
      );
      expect(result.pushed).toBe(true);
      const exists = yield* fs.exists(marker);
      expect(exists).toBe(true);
    })
  );

  it.effect(
    "submits a new monitor when the registry has no live monitor for the pull request",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "yeet-monitor-submit-" });
      // The child's JSON record line, as `monitor --until-ready --detach --json` prints it.
      // Written as JSON text: the fixture script is JavaScript, so the record is
      // a literal the child serializes itself.
      const record = `{"schemaVersion":"yeet-proof-job/v1","jobId":"${SUBMITTED_ID}","phase":"submitted","submittedAt":"2026-10-05T11:00:00.000Z","request":{"mode":"monitor","argv":["monitor","--until-ready","--json"],"checkout":"/repo","branch":"feat/push-first","base":"origin/main","head":"0123456789abcdef0123456789abcdef01234567","forwardedEnvNames":[]},"submitter":{"pid":4242,"cwd":"/repo"},"unit":{"unitName":"beep-proof-${SUBMITTED_ID}.service","slice":"agent-runs.slice","description":"beep-yeet-job","logPath":"/repo/.beep/yeet/jobs/${SUBMITTED_ID}.log","execStart":["/opt/bun"],"execStopPost":["/opt/bun"]},"returnedWaveRowIds":[]}`;
      const fixture = yield* tailFixture(root, `console.log(JSON.stringify(${record}))`);
      // `--detach`, as the planned submit carries it, routes the step through the split executor (AC7).
      const submit = RepoPlanStep.make({ ...fixture.submit, args: A.append(fixture.submit.args, "--detach") });
      const result = yield* finishPublishWithPullRequestForTesting(
        RepoRunPlan.make({ context: fixture.plan.context, steps: [submit] }),
        defaultYeetRunOptions({ message: "fix(repo-cli): first push", pr: true }),
        [submit],
        fixture.recorder,
        fixture.extras,
        false,
        {
          ensurePullRequest: fixture.ensurePullRequest,
          monitorSupport: Effect.succeed("active"),
          listJobs: () => Effect.succeed([finished, otherPr]),
        }
      );
      expect(result.pushed).toBe(true);
      const entries = yield* Ref.get(fixture.recorder);
      expect(A.map(entries, (entry) => entry.step.id)).toEqual([MONITOR_READY_SUBMIT_STEP_ID]);
      expect(A.map(entries, (entry) => entry.result.exitCode)).toEqual([0]);
      expect(A.map(entries, (entry) => entry.status)).not.toContain("skipped");
      // The parent decodes the record from the split output and prints the job id itself.
      const logs = yield* TestConsole.logLines;
      expect(A.join(A.map(logs, String), "\n")).toContain(`[yeet] readiness monitor job: ${SUBMITTED_ID}`);
    })
  );

  it.effect(
    "hands the --body-file summary and the yeet open route to the pull-request create",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "yeet-open-body-" });
      yield* fs.writeFileString(`${root}/body.md`, "## Summary\n\nWhy.\n");
      const fixture = yield* tailFixture(root, "");
      const requests = yield* Ref.make<ReadonlyArray<YeetPrBodyRequest>>([]);
      const ensurePullRequest = (
        _context: RepoRunContext,
        _steps: ReadonlyArray<RepoPlanStep>,
        _recorder: Ref.Ref<ReadonlyArray<YeetExecutedStep>>,
        _message?: O.Option<string>,
        bodyRequest?: YeetPrBodyRequest
      ) =>
        Ref.update(requests, A.appendAll(O.toArray(O.fromUndefinedOr(bodyRequest)))).pipe(
          Effect.andThen(fixture.ensurePullRequest())
        );
      yield* finishPublishWithPullRequestForTesting(
        fixture.plan,
        defaultYeetRunOptions({ bodyFile: "body.md", hostedProof: true, pr: true }),
        [fixture.submit],
        fixture.recorder,
        fixture.extras,
        true,
        { ensurePullRequest, listJobs: () => Effect.succeed([running]) }
      );
      yield* finishPublishWithPullRequestForTesting(
        fixture.plan,
        defaultYeetRunOptions({ bodyFile: "missing.md", pr: true }),
        [fixture.submit],
        fixture.recorder,
        fixture.extras,
        true,
        { ensurePullRequest, listJobs: () => Effect.succeed([running]) }
      );
      const [hosted, fallback] = yield* Ref.get(requests);
      assertSome(
        O.flatMap(O.fromUndefinedOr(hosted), (request) => request.summary),
        "## Summary\n\nWhy.\n"
      );
      expect(hosted?.hostedProof).toBe(true);
      assertNone(O.flatMap(O.fromUndefinedOr(fallback), (request) => request.summary));
      expect(fallback?.hostedProof).toBe(false);
    })
  );

  it.effect(
    "hands a stack layer to the pull-request create and links it only while it is not stacked",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "yeet-stack-link-" });
      const fixture = yield* tailFixture(root, "");
      const handed = yield* Ref.make<ReadonlyArray<O.Option<YeetStackLayerDecision>>>([]);
      const ensurePullRequest = (
        _context: RepoRunContext,
        _steps: ReadonlyArray<RepoPlanStep>,
        _recorder: Ref.Ref<ReadonlyArray<YeetExecutedStep>>,
        _message?: O.Option<string>,
        _bodyRequest?: YeetPrBodyRequest,
        stackLayer?: O.Option<YeetStackLayerDecision>
      ) => Ref.update(handed, A.append(stackLayer ?? O.none())).pipe(Effect.andThen(fixture.ensurePullRequest()));
      const github = recordedGithub((call) =>
        call.method === "POST" && call.path === "{repo}/stacks"
          ? {
              status: 201,
              body: {
                number: 1430,
                open: true,
                base: { ref: "main" },
                pull_requests: [
                  { number: 1426, state: "open", draft: true, merged_at: null, head: { ref: "feat/parent", sha: "a" } },
                  {
                    number: 1427,
                    state: "open",
                    draft: true,
                    merged_at: null,
                    head: { ref: "feat/push-first", sha: "b" },
                  },
                ],
              },
            }
          : undefined
      );
      const layer = (stackNumber: O.Option<number>): O.Option<YeetStackLayerDecision> =>
        YeetStackPublishDecision.cases.Layer.makeOption({
          parentNumber: 1426,
          parentHeadRef: "feat/parent",
          parentHeadSha: Str.repeat(40)("a"),
          trunk: "main",
          stackNumber,
          parentMoved: false,
        });
      const unlinked = layer(O.none());
      const linked = layer(O.some(1430));
      const publishAs = (stackLayer: O.Option<YeetStackLayerDecision>) =>
        finishPublishWithPullRequestForTesting(
          fixture.plan,
          defaultYeetRunOptions({ message: "feat(repo-cli): the layer", pr: true }),
          [fixture.submit],
          fixture.recorder,
          fixture.extras,
          false,
          { ensurePullRequest, listJobs: () => Effect.succeed([running]) }
        ).pipe(Effect.provideService(YeetPublishStackLayer, stackLayer), github.provide);
      yield* publishAs(unlinked);
      yield* publishAs(linked);
      const layers = yield* Ref.get(handed);
      expect(layers).toEqual([unlinked, linked]);
      expect(A.map(github.calls, (call) => [githubCallLine(call), call.body])).toEqual([
        ["POST {repo}/stacks", { pull_requests: [1426, 1427] }],
      ]);
    })
  );

  // `TestClock.withLive`: the contender's lock retry is a real 25 ms sleep,
  // which never elapses on the test clock.
  it.effect(
    "serializes concurrent publishes so only one submits a monitor",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "yeet-monitor-race-" });
      const submits = `${root}/submits.txt`;
      const registered = `${root}/registered.txt`;
      // The fake submit takes long enough that an unlocked second publish would
      // read the registry before this one registers its job.
      const submitSource = A.join(
        [
          'const fs = require("node:fs");',
          "Bun.sleepSync(400);",
          `fs.appendFileSync("${submits}", "submitted\\n");`,
          `fs.writeFileSync("${registered}", "1");`,
        ],
        " "
      );
      const first = yield* tailFixture(root, submitSource);
      const second = yield* tailFixture(root, submitSource);
      const listJobs = () =>
        fs.exists(registered).pipe(
          Effect.map((exists) => (exists ? [unboundSubmitted] : [])),
          Effect.orElseSucceed(() => [])
        );
      const publish = (fixture: typeof first) =>
        finishPublishWithPullRequestForTesting(
          fixture.plan,
          defaultYeetRunOptions({ message: "fix(repo-cli): racing push", pr: true }),
          [fixture.submit],
          fixture.recorder,
          fixture.extras,
          false,
          { ensurePullRequest: fixture.ensurePullRequest, monitorSupport: Effect.succeed("active"), listJobs }
        );
      yield* Effect.all([publish(first), publish(second)], { concurrency: 2 }).pipe(TestClock.withLive);
      const readFileString21 = yield* fs.readFileString(submits);
      expect(readFileString21).toBe("submitted\n");
      const statuses = A.map(
        [...(yield* Ref.get(first.recorder)), ...(yield* Ref.get(second.recorder))],
        (entry) => entry.status === "skipped"
      );
      expect(A.filter(statuses, (skipped) => skipped)).toHaveLength(1);
      expect(statuses).toHaveLength(2);
    })
  );

  // `TestClock.withLive` again: the contender's pause is a real 25 ms sleep.
  it.effect(
    "a contended submit lock announces the wait and interrupts within one pause",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "yeet-submit-lock-" });
      const lockPath = `${root}/.beep/yeet/jobs/ready-monitor-submit.lock`;
      const launcher = yield* ProofJobLauncher.make(root);
      const holder = yield* Effect.forkScoped(launcher.withReadyMonitorSubmitLock(Effect.never));
      yield* Effect.repeat(fs.exists(lockPath), { until: (exists) => exists }).pipe(TestClock.withLive);
      const contender = yield* Effect.forkScoped(launcher.withReadyMonitorSubmitLock(Effect.void));
      yield* Effect.sleep("150 millis").pipe(TestClock.withLive);
      const errorLines22 = yield* TestConsole.errorLines;
      expect(errorLines22).toContainEqual(expect.stringContaining("waiting for the readiness-monitor submit lock"));
      // The old shape sat in an uninterruptible acquire for about a minute.
      const interrupted = yield* Effect.timeoutOption(Fiber.interrupt(contender), "2 seconds").pipe(TestClock.withLive);
      expect(interrupted._tag).toBe("Some");
      // The holder still owns the lock: the contender released nothing it did not take.
      const exists23 = yield* fs.exists(lockPath);
      expect(exists23).toBe(true);
      yield* Fiber.interrupt(holder);
    })
  );

  it.effect(
    "falls back to submitting when the registry cannot be read",
    Effect.fnUntraced(function* () {
      const fs = yield* FileSystem.FileSystem;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "yeet-monitor-fallback-" });
      const fixture = yield* tailFixture(root, 'console.log("no record line")');
      const result = yield* finishPublishWithPullRequestForTesting(
        fixture.plan,
        defaultYeetRunOptions({ message: "fix(repo-cli): registry down", pr: true }),
        [fixture.submit],
        fixture.recorder,
        fixture.extras,
        false,
        {
          ensurePullRequest: fixture.ensurePullRequest,
          monitorSupport: Effect.succeed("active"),
          listJobs: () => YeetCommandError.make({ message: "jobs dir unreadable" }),
        }
      );
      expect(result.pushed).toBe(true);
      const got24 = yield* Ref.get(fixture.recorder);
      expect(A.map(got24, (entry) => entry.step.id)).toEqual([MONITOR_READY_SUBMIT_STEP_ID]);
    })
  );
});
const FixturePackageJson = S.fromJsonString(S.Unknown);

it.layer(commandTestLayer, { timeout: "30 seconds" })("published commit identity", (it) => {
  const fixture = Effect.fn("YeetPublishedHeadTest.fixture")(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const directory = yield* fs.makeTempDirectoryScoped({ prefix: "yeet-published-head-" });
    const root = path.join(directory, "work");
    const remote = path.join(directory, "remote.git");
    yield* fs.makeDirectory(root);
    yield* runFixtureGit(directory, ["init", "--bare", "-q", remote]);
    yield* runFixtureGit(root, ["init", "-q", "--initial-branch=main"]);
    yield* fs.writeFileString(path.join(root, ".gitignore"), ".beep/\n");
    yield* runFixtureGit(root, ["add", ".gitignore"]);
    yield* runFixtureGit(root, ["commit", "-q", "-m", "test: starting head"]);
    const readHead = fs
      .readFileString(path.join(root, ".git/refs/heads/main"))
      .pipe(
        Effect.map(Str.trim),
        Effect.flatMap(S.decodeEffect(GitObjectId)),
        Effect.withSpan("YeetPublishedHeadTest.readHead")
      );
    const startingHead = yield* readHead;
    yield* runFixtureGit(root, ["commit", "-q", "--allow-empty", "-m", "test: generated commit"]);
    const committedHead = yield* readHead;
    yield* runFixtureGit(root, ["remote", "add", "origin", remote]);
    const context = RepoRunContext.make({
      base: "HEAD~1",
      branch: "main",
      cwd: root,
      head: startingHead,
      originalArgv: [],
      packetDir: ".beep/yeet",
      repoRoot: root,
      turbo: TurboPlanSnapshot.make({ graphHealthStatus: "ok", graphHealthWarnings: [], tasks: [] }),
    });
    const recorder = yield* Ref.make<ReadonlyArray<YeetExecutedStep>>([]);
    const extras = yield* Ref.make<YeetVerdictExtrasForTesting>({
      baseFreshness: O.none(),
      mergeReady: O.none(),
      stash: O.none(),
      publishedHeadSha: O.none(),
      committedHeadSha: O.none(),
    });
    const push = RepoPlanStep.make({
      id: "publish:01-git-push",
      label: "publish:git:push",
      phase: "publish",
      command: "git",
      args: ["push", "origin", "HEAD:refs/heads/main"],
      cwd: root,
      scope: "repo",
      mutability: "readonly",
      resume: "never",
    });
    const proofDrift = RepoPlanStep.make({
      ...push,
      id: "full:pre-push",
      label: "full:pre-push",
      phase: "full",
      args: [
        "-c",
        "user.name=fixture",
        "-c",
        "user.email=fixture@example.invalid",
        "-c",
        "commit.gpgsign=false",
        "commit",
        "-q",
        "--allow-empty",
        "-m",
        "test: proof-time head change",
      ],
    });
    const execute = Effect.fn("YeetPublishedHeadTest.execute")(
      (steps: ReadonlyArray<RepoPlanStep>, gates: ReadonlyArray<RepoPlanStep>, proveFirst = false) => {
        const plan = RepoRunPlan.make({ context, steps: [...gates, ...steps] });
        const options = defaultYeetRunOptions({ mode: "publish", pr: false });
        const operation =
          proveFirst === true
            ? runStandardPublishPhasesForTesting(
                plan,
                options,
                gates,
                steps,
                [],
                recorder,
                extras,
                false,
                YeetAttemptStarted.make({
                  attemptId: UUID.make("550e8400-e29b-41d4-a716-446655440000"),
                  runId: "published-head-fixture",
                  branch: context.branch,
                  base: context.base,
                  head: startingHead,
                  mode: "publish",
                  startedAt: "2026-10-30T00:00:00.000Z",
                })
              )
            : runPushFirstPublishPhasesForTesting(plan, options, gates, steps, [], recorder, extras, false);
        return operation.pipe(
          provideRuntimeRootForTesting(
            RuntimeRootChoice.make({ kind: "test-override", root: path.join(directory, "runtime") })
          ),
          Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
          TestClock.withLive
        );
      }
    );
    const hookRuns = path.join(directory, "hook-runs");
    const installPrePushHook = Effect.gen(function* () {
      const hook = path.join(root, ".git/hooks/pre-push");
      yield* fs.makeDirectory(path.dirname(hook), { recursive: true });
      yield* fs.writeFileString(hook, `#!/bin/sh\nprintf x >> '${hookRuns}'\n`);
      yield* fs.chmod(hook, 0o755);
      yield* runFixtureGit(root, ["config", "core.hooksPath", path.dirname(hook)]);
    });
    const hookRunCount = fs.readFileString(hookRuns).pipe(
      Effect.map(Str.length),
      Effect.orElseSucceed(() => 0)
    );
    const executeHosted = (steps: ReadonlyArray<RepoPlanStep>, trustPushedHead = false) =>
      runHostedProofPublishPhasesForTesting(
        RepoRunPlan.make({ context, steps }),
        defaultYeetRunOptions({ hostedProof: true, mode: "publish", pr: false, trustPushedHead }),
        steps,
        [],
        recorder,
        extras,
        true
      ).pipe(
        provideRuntimeRootForTesting(
          RuntimeRootChoice.make({ kind: "test-override", root: path.join(directory, "runtime") })
        ),
        Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
        TestClock.withLive
      );
    return {
      committedHead,
      context,
      execute,
      executeHosted,
      hookRunCount,
      installPrePushHook,
      recorder,
      extras,
      fs,
      path,
      proofDrift,
      push,
      readHead,
      remote,
      root,
      startingHead,
    };
  });

  it.effect("records the actual pushed generated commit while preserving the starting identity", () =>
    Effect.gen(function* () {
      const current = yield* fixture();
      yield* current.execute([current.push], []);
      const remoteHead = yield* current.fs.readFileString(current.path.join(current.remote, "refs/heads/main"));
      expect(Str.trim(remoteHead)).toBe(current.committedHead);
      expect(current.committedHead).not.toBe(current.startingHead);
      expect(current.context.head).toBe(current.startingHead);
      assertSome((yield* Ref.get(current.extras)).publishedHeadSha, current.committedHead);
    })
  );

  it.effect("yeet open pushes the committed head without running any gate", () =>
    Effect.gen(function* () {
      const current = yield* fixture();
      yield* current.executeHosted([current.push]);
      const remoteHead = yield* current.fs.readFileString(current.path.join(current.remote, "refs/heads/main"));
      expect(Str.trim(remoteHead)).toBe(current.committedHead);
      assertSome((yield* Ref.get(current.extras)).publishedHeadSha, current.committedHead);
      const entries = yield* Ref.get(current.recorder);
      expect(A.map(entries, (entry) => entry.step.label)).toEqual(["publish:git:push"]);
    })
  );

  it.effect("yeet open on a worker runs no pre-push hook for a head the remote branch already holds", () =>
    Effect.gen(function* () {
      const current = yield* fixture();
      yield* current.installPrePushHook;
      yield* runFixtureGit(current.root, ["push", "--no-verify", "origin", "HEAD:refs/heads/main"]);
      yield* current.executeHosted([current.push], true);
      const trusted = yield* current.hookRunCount;
      expect(trusted).toBe(0);
      assertSome((yield* Ref.get(current.extras)).publishedHeadSha, current.committedHead);
      const entries = yield* Ref.get(current.recorder);
      expect(A.map(entries, (entry) => [entry.step.args[1], entry.result.exitCode])).toEqual([["--no-verify", 0]]);
      yield* current.executeHosted([current.push]);
      const untrusted = yield* current.hookRunCount;
      expect(untrusted).toBe(1);
    })
  );

  it.effect.each(["absent", "behind"] as const)(
    "yeet open on a worker runs the pre-push hook when the remote branch is %s",
    (state) =>
      Effect.gen(function* () {
        const current = yield* fixture();
        yield* current.installPrePushHook;
        if (state === "behind")
          yield* runFixtureGit(current.root, ["push", "--no-verify", "origin", "HEAD~1:refs/heads/main"]);
        yield* runFixtureGit(current.root, ["push", "--no-verify", "origin", "HEAD:refs/heads/other/main"]);
        yield* current.executeHosted([current.push], true);
        const runs = yield* current.hookRunCount;
        expect(runs).toBe(1);
        const remoteHead = yield* current.fs.readFileString(current.path.join(current.remote, "refs/heads/main"));
        expect(Str.trim(remoteHead)).toBe(current.committedHead);
      })
  );

  it.effect.each(["remote.origin.pushurl", "remote.origin.url"] as const)(
    "yeet open on a worker runs the pre-push hook when a second %s is behind",
    (key) =>
      Effect.gen(function* () {
        const current = yield* fixture();
        yield* current.installPrePushHook;
        yield* runFixtureGit(current.root, ["push", "--no-verify", "origin", "HEAD:refs/heads/main"]);
        const second = `${current.remote}-second`;
        yield* runFixtureGit(current.root, ["init", "-q", "--bare", second]);
        yield* runFixtureGit(current.root, ["config", "--replace-all", key, current.remote]);
        yield* runFixtureGit(current.root, ["config", "--add", key, second]);
        yield* current.executeHosted([current.push], true);
        const runs = yield* current.hookRunCount;
        expect(runs).toBeGreaterThan(0);
        const secondHead = yield* current.fs.readFileString(current.path.join(second, "refs/heads/main"));
        expect(Str.trim(secondHead)).toBe(current.committedHead);
      })
  );

  it.effect("retains no publication identity when the push fails", () =>
    Effect.gen(function* () {
      const current = yield* fixture();
      const failed = RepoPlanStep.make({ ...current.push, args: ["push", "missing-remote", "HEAD"] });
      const error = yield* current.execute([failed], []).pipe(Effect.flip);
      expect(error.message).toContain("publish phase failed");
      assertNone((yield* Ref.get(current.extras)).publishedHeadSha);
      const exists25 = yield* current.fs.exists(current.path.join(current.remote, "refs/heads/main"));
      expect(exists25).toBe(false);
    })
  );

  it.effect("refuses a head that changes during a successful push", () =>
    Effect.gen(function* () {
      const current = yield* fixture();
      const drift = RepoPlanStep.make({
        ...current.push,
        command: "bun",
        args: [
          "--eval",
          'import { spawnSync } from "node:child_process"; const commit = spawnSync("git", ["-c", "user.name=fixture", "-c", "user.email=fixture@example.invalid", "-c", "commit.gpgsign=false", "commit", "-q", "--allow-empty", "-m", "test: concurrent head"], { stdio: "ignore" }); if (commit.status !== 0) process.exit(7); const push = spawnSync("git", ["push", "origin", "HEAD:refs/heads/main"], { stdio: "ignore" }); process.exit(push.status ?? 8);',
        ],
      });
      const error = yield* current.execute([drift], []).pipe(Effect.flip);
      expect(error.message).toContain("head changed during publication");
      assertNone((yield* Ref.get(current.extras)).publishedHeadSha);
      const remoteHead = yield* current.fs.readFileString(current.path.join(current.remote, "refs/heads/main"));
      const expectation2 = expect(Str.trim(remoteHead));
      const readHead3 = yield* current.readHead;
      expectation2.toBe(readHead3);
      expect(Str.trim(remoteHead)).not.toBe(current.committedHead);
    })
  );

  it.effect("refuses a proof head that changes before the push", () =>
    Effect.gen(function* () {
      const current = yield* fixture();
      const gate = RepoPlanStep.make({
        ...current.proofDrift,
        id: "full:00-cheap-gates",
        label: "full:cheap-gates",
      });
      const error = yield* current.execute([current.push], [gate]).pipe(Effect.flip);
      expect(error.message).toContain("head changed during publication");
      assertNone((yield* Ref.get(current.extras)).publishedHeadSha);
      const exists26 = yield* current.fs.exists(current.path.join(current.remote, "refs/heads/main"));
      expect(exists26).toBe(false);
    })
  );

  it.effect("does not invent a publication identity for a plan without a Git push", () =>
    Effect.gen(function* () {
      const current = yield* fixture();
      yield* current.execute([], []);
      assertNone((yield* Ref.get(current.extras)).publishedHeadSha);
      const exists27 = yield* current.fs.exists(current.path.join(current.remote, "refs/heads/main"));
      expect(exists27).toBe(false);
    })
  );

  it.effect("prove-first records the actual pushed commit while preserving the starting identity", () =>
    Effect.gen(function* () {
      const current = yield* fixture();
      yield* current.execute([current.push], [], true);
      const remoteHead = yield* current.fs.readFileString(current.path.join(current.remote, "refs/heads/main"));
      expect(Str.trim(remoteHead)).toBe(current.committedHead);
      expect(current.committedHead).not.toBe(current.startingHead);
      expect(current.context.head).toBe(current.startingHead);
      assertSome((yield* Ref.get(current.extras)).publishedHeadSha, current.committedHead);
    })
  );

  it.effect("prove-first refuses a proof head that changes before the push", () =>
    Effect.gen(function* () {
      const current = yield* fixture();
      const error = yield* current.execute([current.push], [current.proofDrift], true).pipe(Effect.flip);
      expect(error.message).toContain("head changed during publication");
      const readHead28 = yield* current.readHead;
      expect(readHead28).not.toBe(current.committedHead);
      assertNone((yield* Ref.get(current.extras)).publishedHeadSha);
      const exists29 = yield* current.fs.exists(current.path.join(current.remote, "refs/heads/main"));
      expect(exists29).toBe(false);
    })
  );
});

// The publish attempt starts on the checked-out commit and then creates its own
// commit. Goal completion binds a publish verdict to the merged PR head through
// `resolvedHeadSha`, so every fact written after that commit (the cheap-gates
// admission lease, the proof-shadow fact, the verdict and the terminal journal
// row) must name the commit the publish created, not the one it started from.
const encodeInnerLaneReportJson = S.encodeEffect(S.fromJsonString(QualityTaskLaneRunReport));
const decodeLedgerFactHead = S.decodeUnknownOption(
  S.fromJsonString(S.Struct({ fact: S.Struct({ provenance: S.Struct({ headSha: S.String }) }) }))
);

type CommittingPublishOutcome = "pushed" | "push-failed" | "commit-failed" | "interrupted-after-commit";

// The force receipt `runYeet` hands the plan; the attempt-started row carries it unchanged.
const publishTurboForce = TurboForceReceipt.make({
  reasons: ["lockfile-changed"],
  shadow: TurboForceShadowComputed.make({
    kind: "computed",
    reasons: ["patches-changed"],
    installedTrees: InstalledTreesLockfileUnchanged.make({ kind: "lockfile-unchanged" }),
  }),
});

it.layer(commandTestLayer, { timeout: "60 seconds" })("committing publish verdict identity", (it) => {
  const publish = Effect.fn("YeetCommittingPublishTest.publish")(function* (outcome: CommittingPublishOutcome) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const directory = yield* fs.makeTempDirectoryScoped({ prefix: "yeet-committing-publish-" });
    const root = path.join(directory, "work");
    const remote = path.join(directory, "remote.git");
    const runtimeDir = path.join(directory, "runtime");
    const observedLease = path.join(directory, "observed-lease.json");
    const gateHeld = path.join(directory, "gate-held");
    yield* fs.makeDirectory(root);
    yield* runFixtureGit(directory, ["init", "--bare", "-q", remote]);
    yield* runFixtureGit(root, ["init", "-q", "--initial-branch=main"]);
    // The proof-shadow epoch reads these six root files.
    const policyPackDir = path.join(root, "packages", "tooling", "policy-pack", "lint-rules");
    yield* fs.makeDirectory(policyPackDir, { recursive: true });
    yield* fs.writeFileString(path.join(root, ".gitignore"), ".beep/\nnode_modules/\n");
    yield* fs.writeFileString(path.join(root, "bun.lock"), "lockfile\n");
    yield* fs.writeFileString(path.join(root, ".bun-version"), "1.4.0\n");
    yield* fs.writeFileString(path.join(root, ".nvmrc"), "24\n");
    yield* fs.writeFileString(path.join(root, "turbo.json"), "{}\n");
    yield* fs.writeFileString(path.join(root, "tsconfig.base.json"), "{}\n");
    yield* fs.writeFileString(path.join(policyPackDir, "package.json"), '{"version":"9.8.7"}\n');
    yield* runFixtureGit(root, ["add", "."]);
    yield* runFixtureGit(root, ["commit", "-q", "-m", "test: starting head"]);
    yield* runFixtureGit(root, ["remote", "add", "origin", remote]);
    const readHead = fs.readFileString(path.join(root, ".git/refs/heads/main")).pipe(Effect.map(Str.trim));
    const startingHead = yield* readHead;
    // The commit-message guard resolves commitlint from the checkout first.
    const commitlint = path.join(root, "node_modules", ".bin", "commitlint");
    yield* fs.makeDirectory(path.dirname(commitlint), { recursive: true });
    yield* fs.writeFileString(commitlint, "#!/bin/sh\nexit 0\n");
    yield* fs.chmod(commitlint, 0o755);
    yield* fs.writeFileString(path.join(root, "change.txt"), "staged change\n");
    yield* runFixtureGit(root, ["add", "change.txt"]);
    const context = RepoRunContext.make({
      base: startingHead,
      branch: "main",
      cwd: root,
      head: "HEAD",
      originalArgv: [],
      packetDir: ".beep/yeet",
      repoRoot: root,
      turbo: TurboPlanSnapshot.make({ graphHealthStatus: "ok", graphHealthWarnings: [], tasks: [] }),
    });
    const message = "fix(repo-cli): record the pushed head";
    const commit = RepoPlanStep.make({
      id: "commit:01-git-commit",
      label: "commit:git:commit",
      phase: "commit",
      command: outcome === "commit-failed" ? "false" : "git",
      args: [
        "-c",
        "user.name=fixture",
        "-c",
        "user.email=fixture@example.invalid",
        "-c",
        "commit.gpgsign=false",
        "-c",
        "core.hooksPath=/dev/null",
        "commit",
        "-q",
        "-m",
        message,
      ],
      cwd: root,
      scope: "repo",
      mutability: "publish",
      resume: "never",
    });
    // The cheap-gates stand-in copies its own admission lease out of the
    // checkout, leaves one shadowable inner lane, and optionally holds so the
    // test can interrupt the attempt after its commit.
    const gate = RepoPlanStep.make({
      ...commit,
      id: "full:00-cheap-gates",
      label: "full:cheap-gates",
      phase: "full",
      command: "bun",
      args: [
        "--eval",
        `
          import { copyFileSync, readdirSync, writeFileSync } from "node:fs";
          const leases = process.env.TEST_ADMISSION_LEASES;
          const [lease] = readdirSync(leases);
          copyFileSync(leases + "/" + lease, process.env.TEST_OBSERVED_LEASE);
          writeFileSync(process.env.BEEP_YEET_INNER_LANE_REPORT_PATH, process.env.TEST_INNER_LANE_REPORT + "\\n");
          if (process.env.TEST_GATE_HELD) {
            writeFileSync(process.env.TEST_GATE_HELD, "held\\n");
            setInterval(() => {}, 1000);
          }
        `,
      ],
      mutability: "readonly",
      env: {
        TEST_ADMISSION_LEASES: path.join(runtimeDir, "beep", "admit", "leases"),
        TEST_OBSERVED_LEASE: observedLease,
        TEST_INNER_LANE_REPORT: yield* encodeInnerLaneReportJson(
          QualityTaskLaneRunReport.make({
            schemaVersion: "quality-task-lane-run/v1",
            parentLaneId: O.some("full:00-cheap-gates"),
            lanes: [
              QualityTaskLaneRun.make({
                id: "check",
                label: "ci:check",
                status: "passed",
                inputDigest: O.none(),
                commandText: O.some("bun run check"),
              }),
            ],
          })
        ),
        ...(outcome === "interrupted-after-commit" ? { TEST_GATE_HELD: gateHeld } : {}),
      },
    });
    const push = RepoPlanStep.make({
      ...commit,
      id: "publish:01-git-push",
      label: "publish:git:push",
      phase: "publish",
      command: "git",
      args: ["push", "-q", outcome === "push-failed" ? "missing-remote" : "origin", "HEAD:refs/heads/main"],
    });
    const run = yield* runPlanExecutionForTesting(
      RepoRunPlan.make({ context, steps: [commit, gate, push] }),
      defaultYeetRunOptions({ mode: "publish", pr: false, message }),
      O.some(message),
      O.none(),
      O.some(publishTurboForce)
    ).pipe(
      provideRuntimeRootForTesting(RuntimeRootChoice.make({ kind: "test-override", root: runtimeDir })),
      Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({ BEEP_RUN_SCOPES: "0" })),
      TestClock.withLive,
      Effect.forkChild
    );
    if (outcome === "interrupted-after-commit") {
      // The held gate proves the commit step already ran; each check is a real
      // file-system round trip, so no clock is involved in the wait.
      yield* fs.exists(gateHeld).pipe(Effect.repeat({ until: (held) => held }));
      yield* Fiber.interrupt(run);
    }
    const exit = yield* Fiber.await(run);
    const resultArtifactPathForContext = yield* runArtifactPathForContext(context, "verdict.json");
    const verdict = yield* fs
      .readFileString(resultArtifactPathForContext)
      .pipe(Effect.flatMap(YeetVerdictJson.decode), Effect.option);
    const attemptJournalPath30 = yield* attemptJournalPath(context);
    const journal = yield* fs.readFileString(attemptJournalPath30);
    const events = yield* Effect.forEach(
      pipe(journal, Str.split("\n"), A.filter(Str.isNonEmpty)),
      (line) => decodeYeetAttemptJournalEvent(line),
      { concurrency: 1 }
    );
    const proofLedgerPathForCheckout31 = yield* proofLedgerPathForCheckout(root);
    const ledgerHeads = yield* fs.readFileString(proofLedgerPathForCheckout31).pipe(
      Effect.map(
        flow(
          Str.split("\n"),
          A.map((line) => O.map(decodeLedgerFactHead(line), (row) => row.fact.provenance.headSha)),
          A.getSomes
        )
      ),
      Effect.orElseSucceed(A.empty<string>)
    );
    const lease = yield* fs.readFileString(observedLease).pipe(Effect.flatMap(decodeAdmissionLease), Effect.option);
    return {
      events,
      exit,
      finalHead: yield* readHead,
      leaseHead: O.flatMap(lease, (value) => value.resolvedHeadSha),
      ledgerHeads,
      remoteHead: yield* fs
        .readFileString(path.join(remote, "refs/heads/main"))
        .pipe(Effect.map(Str.trim), Effect.option),
      startingHead,
      verdict,
    };
  });

  const startedHead = (events: ReadonlyArray<YeetAttemptJournalEvent>) =>
    pipe(
      A.findFirst(events, YeetAttemptJournalEvent.guards["attempt-started"]),
      O.flatMap((started) => started.resolvedHeadSha)
    );
  const finishedHead = (events: ReadonlyArray<YeetAttemptJournalEvent>) =>
    pipe(
      A.findFirst(events, YeetAttemptJournalEvent.guards["attempt-finished"]),
      O.flatMap((finished) => finished.resolvedHeadSha)
    );
  const terminated = (events: ReadonlyArray<YeetAttemptJournalEvent>) =>
    A.findFirst(events, YeetAttemptJournalEvent.guards["attempt-terminated"]);

  it.effect("records the commit a successful publish created and pushed as the resolved head", () =>
    Effect.gen(function* () {
      const run = yield* publish("pushed");
      assertTrue(run.exit._tag === "Success");
      expect(run.finalHead).not.toBe(run.startingHead);
      assertSome(run.remoteHead, run.finalHead);
      const verdict = O.getOrThrow(run.verdict);
      expect(verdict.mode).toBe("publish");
      expect(verdict.outcome).toBe("success");
      assertSome(verdict.resolvedHeadSha, run.finalHead);
      assertSome(verdict.publishedHeadSha, GitObjectId.make(run.finalHead));
      expect(verdict.head).toBe(run.startingHead);
      assertSome(startedHead(run.events), run.startingHead);
      assertSome(finishedHead(run.events), run.finalHead);
      // The started row records the run's force receipt as it was handed in.
      assertSome(
        pipe(
          A.findFirst(run.events, YeetAttemptJournalEvent.guards["attempt-started"]),
          O.flatMap((started) => started.turboForce),
          O.map((receipt) => receipt.reasons)
        ),
        ["lockfile-changed"]
      );
      // The cheap-gates admission ran after the commit, on the commit's tree.
      assertSome(run.leaseHead, run.finalHead);
      expect(run.ledgerHeads).toEqual([run.finalHead]);
    })
  );

  it.effect("keeps the created commit as the resolved head when the push fails", () =>
    Effect.gen(function* () {
      const run = yield* publish("push-failed");
      assertTrue(run.exit._tag === "Failure");
      expect(run.finalHead).not.toBe(run.startingHead);
      assertNone(run.remoteHead);
      const verdict = O.getOrThrow(run.verdict);
      expect(verdict.outcome).toBe("failure");
      assertSome(verdict.resolvedHeadSha, run.finalHead);
      assertNone(verdict.publishedHeadSha);
      assertSome(finishedHead(run.events), run.finalHead);
      assertSome(run.leaseHead, run.finalHead);
      expect(run.ledgerHeads).toEqual([run.finalHead]);
    })
  );

  it.effect("names the created commit in the terminal row of an attempt interrupted after its commit", () =>
    Effect.gen(function* () {
      const run = yield* publish("interrupted-after-commit");
      assertTrue(run.exit._tag === "Failure" && Cause.hasInterruptsOnly(run.exit.cause));
      expect(run.finalHead).not.toBe(run.startingHead);
      assertNone(run.verdict);
      assertNone(finishedHead(run.events));
      const terminal = O.getOrThrow(terminated(run.events));
      expect(terminal.reason).toBe("interrupted");
      assertSome(terminal.resolvedHeadSha, run.finalHead);
      assertSome(startedHead(run.events), run.startingHead);
      assertSome(run.leaseHead, run.finalHead);
    })
  );

  it.effect("keeps the starting head when the commit step fails", () =>
    Effect.gen(function* () {
      const run = yield* publish("commit-failed");
      assertTrue(run.exit._tag === "Failure");
      expect(run.finalHead).toBe(run.startingHead);
      const verdict = O.getOrThrow(run.verdict);
      expect(verdict.outcome).toBe("failure");
      assertSome(verdict.resolvedHeadSha, run.startingHead);
      assertSome(finishedHead(run.events), run.startingHead);
      assertNone(run.leaseHead);
    })
  );
});
