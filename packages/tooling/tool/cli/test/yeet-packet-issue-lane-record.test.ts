import { MemoryFileSystem } from "@beep/memfs/MemoryFileSystem";
import { QualityTaskLaneRun, QualityTaskLaneRunReport } from "@beep/repo-cli/test/Quality";
import {
  artifactDirForContext,
  failWithIssueArtifacts,
  firstRedLaneRun,
  INNER_LANE_REPORT_FILE_NAME,
  knownSubLaneHintFromOutput,
  laneRunsForWrapper,
  QualityIssueIndex,
  qualityIssuesFromStepResult,
  RepoPlanStep,
  RepoRunContext,
  RepoStepRunResult,
  routeForCategory,
  runArtifactPathForContext,
  TurboPlanSnapshot,
} from "@beep/repo-cli/test/Yeet";
import { provideScopedLayer } from "@beep/test-utils";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import { describe, expect, it } from "@effect/vitest";
import { assertNone, assertSome } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as S from "effect/Schema";
import type { QualityIssue, QualityIssueCategory } from "@beep/repo-cli/test/Yeet";

const PlatformLayer = Layer.mergeAll(MemoryFileSystem.layer, Path.layer, NodeCrypto.layer);

const OSV_HINT = "Inspect the OSV finding and rerun `bun run beep quality github-checks security`.";
const TSCONFIG_SYNC_HINT = "Run `bun run config-sync`, then rerun `bun run beep yeet verify --tier cheap-gates`.";
const TYPOS_HINT =
  "Run the typos checker on the flagged files and fix the spelling, or whitelist intentional terms in `_typos.toml`.";

const contextForRoot = (repoRoot: string): RepoRunContext =>
  RepoRunContext.make({
    repoRoot,
    cwd: repoRoot,
    base: "origin/main",
    head: "HEAD",
    branch: "feat/record-first-packet",
    packetDir: ".beep/yeet",
    originalArgv: [],
    turbo: TurboPlanSnapshot.make({ graphHealthStatus: "ok", graphHealthWarnings: [], packages: [], tasks: [] }),
  });

const context = contextForRoot("/repo");

const wrapperStep = (id: string, label: string, tier: string): RepoPlanStep =>
  RepoPlanStep.make({
    id,
    label,
    phase: "full",
    command: "bun",
    args: ["run", "beep", "quality", "github-checks", tier],
    cwd: "/repo",
    scope: "repo",
    mutability: "readonly",
    resume: "never",
  });

const laneRun = (
  id: string,
  status: QualityTaskLaneRun["status"],
  commandText: O.Option<string> = O.none()
): QualityTaskLaneRun =>
  QualityTaskLaneRun.make({
    id,
    label: id,
    status,
    inputDigest: O.none(),
    commandText,
  });

const reportFor = (parentLaneId: string, lanes: ReadonlyArray<QualityTaskLaneRun>): QualityTaskLaneRunReport =>
  QualityTaskLaneRunReport.make({
    schemaVersion: "quality-task-lane-run/v1",
    parentLaneId: O.some(parentLaneId),
    lanes,
  });

const resultFor = (step: RepoPlanStep, output: string, exitCode = 1): RepoStepRunResult =>
  RepoStepRunResult.make({
    stepId: step.id,
    commandText: "bun run beep quality github-checks pre-push",
    exitCode,
    output,
  });

const onlyIssue = (issues: ReadonlyArray<QualityIssue>): QualityIssue => {
  expect(issues).toHaveLength(1);
  return O.getOrThrowWith(A.head(issues), () => new Error("expected one raw issue"));
};

const rawIssue = (step: RepoPlanStep, output: string, lanes: ReadonlyArray<QualityTaskLaneRun>): QualityIssue =>
  onlyIssue(qualityIssuesFromStepResult(context, step, resultFor(step, output), lanes));

const fullProofStep = wrapperStep("full:01-pre-push", "full:pre-push", "pre-push");
const cheapGatesStep = wrapperStep("full:00-cheap-gates", "full:cheap-gates", "cheap-gates");

// Sequential pre-push tier: the OSV lane passes and prints its marker, then
// coverage fails on a property flake. The whole-output scan used to pick OSV.
const fullProofOutput = A.join(
  [
    "[beep-cli] pre-push: running lane quality:security",
    "[beep-cli] quality:security: bun run beep quality github-checks security",
    "[github-checks] security: osv scan",
    "[beep-cli] security:osv-scan: docker run --rm ghcr.io/google/osv-scanner:latest --lockfile bun.lock",
    "No vulnerabilities found (checked 2309 packages, 2 ignored)",
    "[beep-cli] quality:security: ok in 4200ms",
    "[beep-cli] pre-push: running lane quality:coverage",
    "[beep-cli] quality:coverage: bun run beep ci lane coverage",
    "FAIL packages/acp/test/protocol.test.ts > round-trips every request",
    "Error: Property failed after 12 tests",
    "[beep-cli] quality:coverage: failed in 91000ms",
    "[beep-cli] pre-push: first red quality:coverage; skipped 1 lane(s) after red",
    '[beep-quality-task-lane-run] {"schemaVersion":"quality-task-lane-run/v1","lanes":[]}',
  ],
  "\n"
);

const fullProofLanes: ReadonlyArray<QualityTaskLaneRun> = [
  laneRun("quality:security", "passed", O.some("bun run beep quality github-checks security")),
  laneRun("quality:coverage", "failed", O.some("bun run beep ci lane coverage")),
  laneRun("quality:docgen", "not-run-early-stop", O.some("bun run beep ci lane docgen")),
];

const cheapGatesOutput = A.join(
  [
    "[beep-cli] cheap-gates: running lane repo-sanity:tsconfig-sync",
    "[beep-cli] cheap-gates: running lane lint:private-home-paths",
    "[beep-cli] cheap-gates: running lane quality:cache-policy",
    "[beep-cli] repo-sanity:tsconfig-sync: bun run beep tsconfig-sync --check",
    "[beep-cli] lint:private-home-paths: bun run beep laws private-home-paths --check",
    "[beep-cli] quality:cache-policy: bun run beep quality cache-policy",
    "private-home-paths: 0 errors in 412 files",
    "[beep-cli] lint:private-home-paths: ok in 300ms",
    "Cache policy passed.",
    "[beep-cli] quality:cache-policy: ok in 900ms",
    "tsconfig.json drifts from the workspace manifests",
    "[beep-cli] repo-sanity:tsconfig-sync: failed in 1200ms",
    "[beep-cli] cheap-gates: first red repo-sanity:tsconfig-sync; skipped 0 lane(s) after red",
    "[beep-cli] cheap-gates: failed 1 step(s)",
    "[beep-cli]   repo-sanity:tsconfig-sync: exit 1",
    "[beep-cli]     command: bun run beep tsconfig-sync --check",
  ],
  "\n"
);

const cheapGatesLanes: ReadonlyArray<QualityTaskLaneRun> = [
  laneRun("lint:private-home-paths", "passed", O.some("bun run beep laws private-home-paths --check")),
  laneRun("quality:cache-policy", "passed", O.some("bun run beep quality cache-policy")),
  laneRun("repo-sanity:tsconfig-sync", "failed", O.some("bun run beep tsconfig-sync --check")),
];

describe("yeet packet issue lane record", () => {
  it.each<readonly [QualityIssueCategory, string, string]>([
    ["parser-error", "quality-review-fix-loop", "Issue parser failed to classify output"],
    ["unknown-raw", "quality-review-fix-loop", "Raw quality output needs classification"],
    ["build", "quality-review-fix-loop", "Build failure"],
    ["repo-export-policy", "quality-review-fix-loop", "Stale repo-export workflow reference"],
    ["security-audit", "quality-review-fix-loop", "Security audit failure"],
    ["pr-review", "github:gh-address-comments", "Actionable PR review thread"],
    ["greptile-review", "quality-review-fix-loop", "Greptile closeout gate failure"],
    ["bot-review", "quality-review-fix-loop", "Hosted review bot finding"],
    ["schema-first-policy", "schema-first-development", "Schema-first policy finding"],
  ])("routes %s to its remediation skill with an actionable reason", (category, skill, reason) => {
    expect(routeForCategory(category)).toEqual([{ skill, reason }]);
  });

  it("keeps an absent diagnostic unknown instead of inventing a remediation", () => {
    assertNone(knownSubLaneHintFromOutput(undefined));
  });

  it("uses diagnostic order rather than catalog order within an uncollected lane", () => {
    const hint = knownSubLaneHintFromOutput("typos finished\nrepo-sanity:tsconfig-sync failed");
    expect(O.getOrThrow(hint)).toMatchObject({ category: "repo-law", subCategory: "tsconfig-sync" });

    const reversed = knownSubLaneHintFromOutput("repo-sanity:tsconfig-sync finished\ntypos failed");
    expect(O.getOrThrow(reversed)).toMatchObject({ category: "lint-tool", subCategory: "typos" });
  });

  it("does not infer a failed lane from passing siblings when the record is missing", () => {
    const coverage = rawIssue(fullProofStep, fullProofOutput, []);
    expect(coverage).toMatchObject({
      category: "command-failure",
      message: "full:pre-push failed with exit code 1.",
    });
    expect(coverage.subCategory).toBeUndefined();
    expect(coverage.remediation).toBeUndefined();
    expect(rawIssue(cheapGatesStep, cheapGatesOutput, [])).toMatchObject({
      category: "repo-law",
      subCategory: "tsconfig-sync",
      remediation: TSCONFIG_SYNC_HINT,
    });
  });

  it("keeps zero-error output generic and uses the first recorded failure", () => {
    const output = A.join(
      [
        "[beep-cli] lint:private-home-paths: ok in 1200ms",
        "Found 5 warnings and 0 errors.",
        "[beep-cli] lint:oxlint: ok in 300ms",
        "[beep-cli] cheap-gates: failed 2 step(s)",
        '[beep-quality-task-lane-run] {"lanes":[{"id":"quality:catalog-usage","status":"failed"},{"id":"lint:private-home-paths","status":"passed"}]}',
      ],
      "\n"
    );
    const unknown = rawIssue(cheapGatesStep, output, []);
    expect(unknown.message).toBe("full:cheap-gates failed with exit code 1.");
    expect(unknown.subCategory).toBeUndefined();
    expect(unknown.remediation).toBeUndefined();
    expect(
      rawIssue(cheapGatesStep, output, [
        laneRun("lint:private-home-paths", "passed"),
        laneRun("quality:catalog-usage", "failed", O.some("bun run beep quality catalog-usage")),
        laneRun("lint:oxlint", "passed"),
        laneRun("fallow:audit", "failed"),
      ])
    ).toMatchObject({
      subCategory: "quality:catalog-usage",
      remediation: "bun run beep quality catalog-usage",
    });
  });

  it.each([
    "[beep-cli] lint:private-home-paths: exit 0",
    '[beep-quality-task-lane-run] {"lanes":[{"id":"quality:catalog-usage","status":"failed"},{"id":"lint:private-home-paths","status":"passed"}]}',
    '[beep-github-check-run] {"lanes":[{"id":"quality:catalog-usage","status":"failed"},{"id":"lint:private-home-paths","status":"passed"}]}',
    "[beep-cli] quality:catalog-usage: failed with exit code 1\n[beep-cli] lint:private-home-paths: failed with exit code 2",
    "[beep-cli]   quality:catalog-usage: exit 1\n[beep-cli]   lint:private-home-paths: exit 0",
    "[beep-cli] quality:catalog-usage: failed in 10ms\n[beep-cli] lint:private-home-paths: failed in 20ms",
  ])("does not guess a known lane after an unknown first failure: %s", (output) => {
    const issue = rawIssue(cheapGatesStep, output, []);
    expect(issue.message).toBe("full:cheap-gates failed with exit code 1.");
    expect(issue.subCategory).toBeUndefined();
    expect(issue.remediation).toBeUndefined();
  });

  it("names the red coverage lane instead of the passing OSV marker", () => {
    const issue = rawIssue(fullProofStep, fullProofOutput, fullProofLanes);

    expect(issue).toMatchObject({
      category: "command-failure",
      subCategory: "quality:coverage",
      message: "full:pre-push failed in quality:coverage with exit code 1.",
      remediation: "bun run beep ci lane coverage",
      confidence: "raw",
      label: "full:pre-push",
    });
    expect(A.map(issue.routing, (route) => route.skill)).toEqual(["quality-review-fix-loop"]);
  });

  it("gives the cheap-gates issue the red tsconfig hint while cache-policy passed", () => {
    expect(rawIssue(cheapGatesStep, cheapGatesOutput, cheapGatesLanes)).toMatchObject({
      category: "repo-law",
      subCategory: "tsconfig-sync",
      message: "full:cheap-gates failed in tsconfig-sync with exit code 1.",
      remediation: TSCONFIG_SYNC_HINT,
    });
  });

  it("keeps a marker found inside the red lane's own segment", () => {
    const output = A.join(
      [
        "[beep-cli] pre-push: running lane quality:security",
        "[beep-cli] quality:security: bun run beep quality github-checks security",
        "[beep-cli] security:osv-scan: docker run --rm ghcr.io/google/osv-scanner:latest",
        "No vulnerabilities found (checked 2309 packages, 2 ignored)",
        "[beep-cli] quality:security: ok in 4200ms",
        "[beep-cli] pre-push: running lane quality:lint-policy",
        "[beep-cli] quality:lint-policy: bun run beep ci lane lint-policy",
        "[beep-cli] lint:typos: typos",
        "error: misspelling found in docs/README.md",
        "[beep-cli] lint:typos: failed in 12ms",
        "[beep-cli] quality:lint-policy: failed in 40ms",
        "[beep-cli] pre-push: first red quality:lint-policy; skipped 2 lane(s) after red",
      ],
      "\n"
    );

    expect(
      rawIssue(fullProofStep, output, [
        laneRun("quality:security", "passed", O.some("bun run beep quality github-checks security")),
        laneRun("quality:lint-policy", "failed", O.some("bun run beep ci lane lint-policy")),
      ])
    ).toMatchObject({
      category: "lint-tool",
      subCategory: "typos",
      message: "full:pre-push failed in typos with exit code 1.",
      remediation: TYPOS_HINT,
    });
  });

  it("classifies a red lane by its own label when no catalog hint applies", () => {
    const output = A.join(
      [
        "[beep-cli] quality:security: bun run beep quality github-checks security",
        "[beep-cli] security:osv-scan: docker run --rm ghcr.io/google/osv-scanner:latest",
        "[beep-cli] quality:security: ok in 4200ms",
        "[beep-cli] quality:test: bun run beep ci lane test",
        "FAIL packages/acp/test/protocol.test.ts",
        "[beep-cli] quality:test: failed in 3000ms",
      ],
      "\n"
    );

    expect(
      rawIssue(fullProofStep, output, [
        laneRun("quality:security", "passed", O.some("bun run beep quality github-checks security")),
        laneRun("quality:test", "failed", O.some("bun run beep ci lane test")),
      ])
    ).toMatchObject({
      category: "test",
      subCategory: "quality:test",
      message: "full:pre-push failed in quality:test with exit code 1.",
      remediation: "bun run beep ci lane test",
    });
  });

  it("follows the first red lane in record order when several lanes failed", () => {
    expect(
      rawIssue(fullProofStep, "", [
        laneRun("quality:check", "failed", O.some("bun run beep ci lane check")),
        laneRun("quality:coverage", "failed", O.some("bun run beep ci lane coverage")),
      ])
    ).toMatchObject({
      subCategory: "quality:check",
      message: "full:pre-push failed in quality:check with exit code 1.",
      remediation: "bun run beep ci lane check",
    });
  });

  it("leaves a red lane without a hint or command as a bare lane attribution", () => {
    const issue = rawIssue(fullProofStep, fullProofOutput, [laneRun("quality:coverage", "failed")]);

    expect(issue).toMatchObject({
      category: "command-failure",
      subCategory: "quality:coverage",
      message: "full:pre-push failed in quality:coverage with exit code 1.",
    });
    expect(issue.remediation).toBeUndefined();
  });

  // Without a recorded failed lane, successful siblings remain non-evidence.
  it("keeps attribution generic when the record names no red lane", () => {
    expect(
      rawIssue(fullProofStep, fullProofOutput, [
        laneRun("quality:security", "passed", O.some("bun run beep quality github-checks security")),
        laneRun("quality:coverage", "passed", O.some("bun run beep ci lane coverage")),
      ])
    ).toMatchObject({ category: "command-failure", message: "full:pre-push failed with exit code 1." });
  });

  it("produces no issues for a passing wrapper even when the record has a red lane", () => {
    expect(
      qualityIssuesFromStepResult(context, fullProofStep, resultFor(fullProofStep, "", 0), fullProofLanes)
    ).toEqual([]);
  });
});

describe("inner-lane report selectors", () => {
  it("selects only the wrapper's own lanes, in append order across reports", () => {
    const reports = [
      reportFor("full:other", [laneRun("security:osv-scan", "failed")]),
      reportFor(fullProofStep.id, [laneRun("quality:security", "passed")]),
      reportFor(fullProofStep.id, [laneRun("quality:coverage", "failed")]),
    ];

    expect(A.map(laneRunsForWrapper(reports, fullProofStep.id), (lane) => lane.id)).toEqual([
      "quality:security",
      "quality:coverage",
    ]);
    expect(laneRunsForWrapper(reports, "full:unknown")).toEqual([]);
  });

  it("finds the first red lane and none when every lane passed", () => {
    assertSome(
      O.map(firstRedLaneRun(fullProofLanes), (lane) => lane.id),
      "quality:coverage"
    );
    assertNone(firstRedLaneRun([laneRun("quality:security", "passed")]));
  });
});

const encodeReport = S.encodeEffect(S.fromJsonString(QualityTaskLaneRunReport));
const decodeIndex = S.decodeEffect(S.fromJsonString(QualityIssueIndex));

const withTempRepo = <Result, Error, Requirements>(
  use: (repoRoot: string) => Effect.Effect<Result, Error, Requirements>
) =>
  Effect.acquireUseRelease(
    Effect.flatMap(FileSystem.FileSystem, (fs) => fs.makeTempDirectory()),
    use,
    (repoRoot) =>
      Effect.flatMap(FileSystem.FileSystem, (fs) => fs.remove(repoRoot, { recursive: true }).pipe(Effect.orDie))
  ).pipe(provideScopedLayer(PlatformLayer));

const readIssueIndex = Effect.fn("YeetPacketIssueLaneRecordTest.readIssueIndex")(function* (
  repoContext: RepoRunContext
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const artifactDir = yield* artifactDirForContext(repoContext);
  const index = yield* fs
    .readFileString(path.join(artifactDir, "quality-issue-index.json"))
    .pipe(Effect.flatMap(decodeIndex));
  return { artifactDir, index };
});

describe("failWithIssueArtifacts", () => {
  it.effect("threads the run's durable lane-run record into the failure packet", () =>
    withTempRepo((repoRoot) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const repoContext = contextForRoot(repoRoot);
        const reportPath = yield* runArtifactPathForContext(repoContext, INNER_LANE_REPORT_FILE_NAME);
        yield* fs.makeDirectory(path.dirname(reportPath), { recursive: true });
        const lines = yield* Effect.forEach(
          [
            reportFor(fullProofStep.id, A.take(fullProofLanes, 1)),
            // A red OSV lane recorded under a different wrapper must not leak in.
            reportFor("full:other", [laneRun("security:osv-scan", "failed", O.some("docker run osv-scanner"))]),
            reportFor(fullProofStep.id, A.drop(fullProofLanes, 1)),
          ],
          // `encodeReport` also accepts `ParseOptions`, so passing it bare would
          // select the data-last `forEach` overload and leak `unknown` channels.
          (report) => encodeReport(report),
          { concurrency: 1 }
        );
        yield* fs.writeFileString(reportPath, `${A.join(lines, "\n")}\n`);

        const error = yield* failWithIssueArtifacts(
          repoContext,
          [fullProofStep],
          [resultFor(fullProofStep, fullProofOutput)],
          "yeet verification proof failed."
        ).pipe(Effect.flip);
        expect(error.exitCode).toBe(1);
        expect(error.command).toBe("bun run beep quality github-checks pre-push");

        const { artifactDir, index } = yield* readIssueIndex(repoContext);
        expect(onlyIssue(index.issues)).toMatchObject({
          category: "command-failure",
          subCategory: "quality:coverage",
          message: "full:pre-push failed in quality:coverage with exit code 1.",
          remediation: "bun run beep ci lane coverage",
        });

        const packetFiles = yield* fs.readDirectory(path.join(artifactDir, "packets"));
        expect(packetFiles).toHaveLength(1);
        const packet = yield* fs.readFileString(path.join(artifactDir, "packets", ...A.take(packetFiles, 1)));
        expect(packet).toContain("bun run beep ci lane coverage");
        expect(packet).not.toContain(OSV_HINT);
      })
    )
  );

  it.effect("keeps the failure packet generic without a failed-lane record", () =>
    withTempRepo((repoRoot) =>
      Effect.gen(function* () {
        const repoContext = contextForRoot(repoRoot);
        yield* failWithIssueArtifacts(
          repoContext,
          [fullProofStep],
          [resultFor(fullProofStep, fullProofOutput)],
          "yeet verification proof failed."
        ).pipe(Effect.flip);

        const { index } = yield* readIssueIndex(repoContext);
        const issue = onlyIssue(index.issues);
        expect(issue.message).toBe("full:pre-push failed with exit code 1.");
        expect(issue.subCategory).toBeUndefined();
        expect(issue.remediation).toBeUndefined();
      })
    )
  );
});
