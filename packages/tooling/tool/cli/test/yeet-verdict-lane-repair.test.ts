import { QualityTaskLaneRun, QualityTaskLaneRunReport } from "@beep/repo-cli/test/Quality";
import {
  BuildYeetVerdictInput,
  buildYeetVerdictForTesting,
  knownSubLaneRemediationForLaneId,
  knownSubLaneRemediationFromLaneOutput,
  knownSubLaneRemediationFromOutput,
  laneOutputSegment,
  RepoPlanStep,
  RepoStepRunResult,
  YeetExecutedStep,
} from "@beep/repo-cli/test/Yeet";
import { describe, expect, it } from "@effect/vitest";
import { assertNone, assertSome } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as HashSet from "effect/HashSet";
import * as O from "effect/Option";
import type { YeetVerdict, YeetVerdictLane } from "@beep/repo-cli/test/Yeet";

const OSV_HINT = "Inspect the OSV finding and rerun `bun run beep quality github-checks security`.";
const TSCONFIG_SYNC_HINT = "Run `bun run config-sync`, then rerun `bun run beep yeet verify --tier cheap-gates`.";
const SHADCN_HINT =
  "Run `bun run lint:shadcn`, fix every finding with the recipes in docs/runbooks/design-system-lint.md (no allow-lists or disable comments), then rerun the failing tier.";
const TYPOS_HINT =
  "Run the typos checker on the flagged files and fix the spelling, or whitelist intentional terms in `_typos.toml`.";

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

const buildVerdict = (
  step: RepoPlanStep,
  output: string,
  lanes: ReadonlyArray<QualityTaskLaneRun>,
  exitCode = 1
): YeetVerdict =>
  buildYeetVerdictForTesting(
    BuildYeetVerdictInput.make({
      base: "origin/main",
      branch: "feat/grouped-report",
      createdAt: "2026-09-12T00:00:00.000Z",
      executed: [
        YeetExecutedStep.make({
          result: RepoStepRunResult.make({
            stepId: step.id,
            commandText: "bun run beep quality github-checks pre-push",
            exitCode,
            output,
          }),
          step,
        }),
      ],
      innerLaneReports: A.isReadonlyArrayEmpty(lanes)
        ? []
        : [
            QualityTaskLaneRunReport.make({
              schemaVersion: "quality-task-lane-run/v1",
              parentLaneId: O.some(step.id),
              lanes,
            }),
          ],
      head: "HEAD",
      message: exitCode === 0 ? "yeet verification proof passed." : "yeet verification proof failed.",
      mode: "verify",
      outcome: exitCode === 0 ? "success" : "failure",
      packetPaths: [],
      planned: [step],
      proofTier: O.some("full"),
      runId: "feat/grouped-report",
    })
  );

const laneById = (verdict: YeetVerdict, id: string): YeetVerdictLane =>
  O.getOrThrowWith(
    A.findFirst(verdict.lanes, (lane) => lane.id === id),
    () => new Error(`verdict has no lane ${id}`)
  );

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

// Concurrent pre-push tier: security launches first, lint-policy launches
// second, security finishes after lint-policy launched, and only then does
// lint-policy print its typos marker and fail. A sibling outcome line used to
// end lint-policy's segment before the marker.
const concurrentTypoOutput = A.join(
  [
    "[beep-cli] pre-push: running lane quality:security",
    "[beep-cli] pre-push: running lane quality:lint-policy",
    "[beep-cli] quality:security: bun run beep quality github-checks security",
    "[beep-cli] quality:lint-policy: bun run beep ci lane lint-policy",
    "No vulnerabilities found (checked 2309 packages, 2 ignored)",
    "[beep-cli] quality:security: ok in 4200ms",
    "[beep-cli] lint:typos: typos",
    "error: misspelling found in docs/README.md",
    "[beep-cli] lint:typos: failed in 12ms",
    "[beep-cli] quality:lint-policy: failed in 40ms",
    "[beep-cli] pre-push: first red quality:lint-policy; skipped 0 lane(s) after red",
  ],
  "\n"
);

describe("yeet verdict lane repair commands", () => {
  it("uses explicit failed-lane lines without borrowing passing siblings", () => {
    assertNone(knownSubLaneRemediationFromOutput(fullProofOutput));
    assertSome(knownSubLaneRemediationFromOutput(cheapGatesOutput), TSCONFIG_SYNC_HINT);
    assertNone(
      knownSubLaneRemediationFromOutput("lint:private-home-paths: ok in 1200ms\nFound 5 warnings and 0 errors.")
    );
  });

  it("gives the tier lane and the red coverage lane coverage's own command instead of the passing OSV marker", () => {
    const verdict = buildVerdict(fullProofStep, fullProofOutput, [
      laneRun("quality:security", "passed", O.some("bun run beep quality github-checks security")),
      laneRun("quality:coverage", "failed", O.some("bun run beep ci lane coverage")),
      laneRun("quality:docgen", "not-run-early-stop", O.some("bun run beep ci lane docgen")),
    ]);

    expect(laneById(verdict, fullProofStep.id)).toMatchObject({
      status: "failed",
      repairCommand: "bun run beep ci lane coverage",
    });
    expect(laneById(verdict, "quality:coverage")).toMatchObject({
      status: "failed",
      repairCommand: "bun run beep ci lane coverage",
    });
    expect(laneById(verdict, "quality:security").repairCommand).toBeUndefined();
    expect(laneById(verdict, "quality:docgen").repairCommand).toBeUndefined();
  });

  it("gives the cheap-gates tier lane the red tsconfig hint while cache-policy passed", () => {
    const verdict = buildVerdict(cheapGatesStep, cheapGatesOutput, [
      laneRun("lint:private-home-paths", "passed", O.some("bun run beep laws private-home-paths --check")),
      laneRun("quality:cache-policy", "passed", O.some("bun run beep quality cache-policy")),
      laneRun("repo-sanity:tsconfig-sync", "failed", O.some("bun run beep tsconfig-sync --check")),
    ]);

    expect(laneById(verdict, cheapGatesStep.id).repairCommand).toBe(TSCONFIG_SYNC_HINT);
    expect(laneById(verdict, "repo-sanity:tsconfig-sync").repairCommand).toBe(TSCONFIG_SYNC_HINT);
    expect(laneById(verdict, "quality:cache-policy").repairCommand).toBeUndefined();
    expect(laneById(verdict, "lint:private-home-paths").repairCommand).toBeUndefined();
  });

  it("keeps a sub-lane marker found inside the red lane's own segment over its launch command", () => {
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
    const verdict = buildVerdict(fullProofStep, output, [
      laneRun("quality:security", "passed", O.some("bun run beep quality github-checks security")),
      laneRun("quality:lint-policy", "failed", O.some("bun run beep ci lane lint-policy")),
    ]);

    expect(laneById(verdict, fullProofStep.id).repairCommand).toBe(TYPOS_HINT);
    expect(laneById(verdict, "quality:lint-policy").repairCommand).toBe(TYPOS_HINT);
  });

  it("gives the tier lane the wrapper's own command when the red lane carries no repair command", () => {
    // `commandText` is optional in `quality-task-lane-run/v1`. A red lane with
    // neither a catalog hint nor a launch command must not send the tier lane
    // back to the whole-output scan, where the passing OSV marker wins.
    const verdict = buildVerdict(fullProofStep, fullProofOutput, [
      laneRun("quality:security", "passed", O.some("bun run beep quality github-checks security")),
      laneRun("quality:coverage", "failed"),
    ]);

    expect(laneById(verdict, fullProofStep.id).repairCommand).toBe("bun run beep quality github-checks pre-push");
    expect(laneById(verdict, "quality:coverage").repairCommand).toBeUndefined();
    expect(laneById(verdict, "quality:security").repairCommand).toBeUndefined();
  });

  it("still finds the red lane's marker when a concurrent sibling finished after the lane launched", () => {
    const verdict = buildVerdict(fullProofStep, concurrentTypoOutput, [
      laneRun("quality:security", "passed", O.some("bun run beep quality github-checks security")),
      laneRun("quality:lint-policy", "failed", O.some("bun run beep ci lane lint-policy")),
    ]);

    expect(laneById(verdict, fullProofStep.id).repairCommand).toBe(TYPOS_HINT);
    expect(laneById(verdict, "quality:lint-policy").repairCommand).toBe(TYPOS_HINT);
    expect(laneById(verdict, "quality:security").repairCommand).toBeUndefined();
  });

  it("follows the first red lane in record order when several lanes failed", () => {
    const verdict = buildVerdict(fullProofStep, "", [
      laneRun("quality:check", "failed", O.some("bun run beep ci lane check")),
      laneRun("quality:coverage", "failed", O.some("bun run beep ci lane coverage")),
    ]);

    expect(laneById(verdict, fullProofStep.id).repairCommand).toBe("bun run beep ci lane check");
    expect(laneById(verdict, "quality:check").repairCommand).toBe("bun run beep ci lane check");
    expect(laneById(verdict, "quality:coverage").repairCommand).toBe("bun run beep ci lane coverage");
  });

  it("keeps the whole-output scan and wrapper command fallbacks for wrappers without a lane-run record", () => {
    const withMarker = buildVerdict(fullProofStep, "[beep-cli] lint:typos: typos\nerror: misspelling found", []);
    const withoutMarker = buildVerdict(fullProofStep, "segmentation fault", []);

    expect(laneById(withMarker, fullProofStep.id).repairCommand).toBe(TYPOS_HINT);
    expect(laneById(withoutMarker, fullProofStep.id).repairCommand).toBe("bun run beep quality github-checks pre-push");
    expect(withMarker.lanes).toHaveLength(1);
  });

  it("leaves passing wrappers and lanes without repair commands", () => {
    const verdict = buildVerdict(
      fullProofStep,
      fullProofOutput,
      [laneRun("quality:security", "passed", O.some("bun run beep quality github-checks security"))],
      0
    );

    expect(laneById(verdict, fullProofStep.id).repairCommand).toBeUndefined();
    expect(laneById(verdict, "quality:security").repairCommand).toBeUndefined();
  });
});

describe("lane-run hint helpers", () => {
  it("matches catalog hints by exact lane id only", () => {
    assertSome(knownSubLaneRemediationForLaneId("repo-sanity:tsconfig-sync"), TSCONFIG_SYNC_HINT);
    assertSome(knownSubLaneRemediationForLaneId("lint:shadcn"), SHADCN_HINT);
    // The pre-push `quality:shadcn-lint` lane retired on 2026-11-02; only the root task id matches.
    assertNone(knownSubLaneRemediationForLaneId("quality:shadcn-lint"));
    assertSome(knownSubLaneRemediationFromOutput("[beep-cli] lint:shadcn: failed in 12ms"), SHADCN_HINT);
    assertNone(knownSubLaneRemediationForLaneId("quality:coverage"));
    assertNone(knownSubLaneRemediationForLaneId("repo-sanity:unknown"));
  });

  it("slices one lane's segment between its launch line and its outcome line", () => {
    const siblings = HashSet.make("quality:security", "quality:coverage");
    assertSome(
      laneOutputSegment(fullProofOutput, "quality:coverage", siblings),
      A.join(
        [
          "[beep-cli] quality:coverage: bun run beep ci lane coverage",
          "FAIL packages/acp/test/protocol.test.ts > round-trips every request",
          "Error: Property failed after 12 tests",
          "[beep-cli] quality:coverage: failed in 91000ms",
        ],
        "\n"
      )
    );
    assertSome(
      laneOutputSegment(fullProofOutput, "quality:security", siblings),
      A.join(
        [
          "[beep-cli] quality:security: bun run beep quality github-checks security",
          "[github-checks] security: osv scan",
          "[beep-cli] security:osv-scan: docker run --rm ghcr.io/google/osv-scanner:latest --lockfile bun.lock",
          "No vulnerabilities found (checked 2309 packages, 2 ignored)",
          "[beep-cli] quality:security: ok in 4200ms",
        ],
        "\n"
      )
    );
    assertNone(laneOutputSegment(fullProofOutput, "quality:docgen", siblings));
    assertNone(laneOutputSegment(undefined, "quality:docgen", siblings));
  });

  it("cuts a segment at a sibling launch line when the lane never printed an outcome", () => {
    const output = A.join(
      [
        "[beep-cli] repo-sanity:tsconfig-sync: bun run beep tsconfig-sync --check",
        "tsconfig.json drifts from the workspace manifests",
        "[beep-cli] quality:cache-policy: bun run beep quality cache-policy",
        "Cache policy passed.",
      ],
      "\n"
    );
    const siblings = HashSet.make("repo-sanity:tsconfig-sync", "quality:cache-policy");

    assertSome(
      laneOutputSegment(output, "repo-sanity:tsconfig-sync", siblings),
      A.join(
        [
          "[beep-cli] repo-sanity:tsconfig-sync: bun run beep tsconfig-sync --check",
          "tsconfig.json drifts from the workspace manifests",
        ],
        "\n"
      )
    );
  });

  it("lets a sibling's later outcome line through the segment but drops it from the text", () => {
    const siblings = HashSet.make("quality:security", "quality:lint-policy");

    assertSome(
      laneOutputSegment(concurrentTypoOutput, "quality:lint-policy", siblings),
      A.join(
        [
          "[beep-cli] quality:lint-policy: bun run beep ci lane lint-policy",
          "No vulnerabilities found (checked 2309 packages, 2 ignored)",
          "[beep-cli] lint:typos: typos",
          "error: misspelling found in docs/README.md",
          "[beep-cli] lint:typos: failed in 12ms",
          "[beep-cli] quality:lint-policy: failed in 40ms",
        ],
        "\n"
      )
    );
    assertSome(
      knownSubLaneRemediationFromLaneOutput(concurrentTypoOutput, "quality:lint-policy", siblings),
      TYPOS_HINT
    );
  });

  it("keeps a passing sibling's outcome label from naming the hint", () => {
    // `docgen` is a catalog needle; the docgen lane passing inside coverage's
    // window must not turn a coverage failure into a docgen hint.
    const output = A.join(
      [
        "[beep-cli] quality:docgen: bun run beep ci lane docgen",
        "[beep-cli] quality:coverage: bun run beep ci lane coverage",
        "[beep-cli] quality:docgen: ok in 3000ms",
        "FAIL packages/acp/test/protocol.test.ts > round-trips every request",
        "[beep-cli] quality:coverage: failed in 91000ms",
      ],
      "\n"
    );
    const siblings = HashSet.make("quality:docgen", "quality:coverage");

    assertSome(
      laneOutputSegment(output, "quality:coverage", siblings),
      A.join(
        [
          "[beep-cli] quality:coverage: bun run beep ci lane coverage",
          "FAIL packages/acp/test/protocol.test.ts > round-trips every request",
          "[beep-cli] quality:coverage: failed in 91000ms",
        ],
        "\n"
      )
    );
    assertNone(knownSubLaneRemediationFromLaneOutput(output, "quality:coverage", siblings));
  });

  it("scans only tagged lines inside the lane segment for markers", () => {
    const siblings = HashSet.make("quality:security", "quality:coverage");
    const unixNoise = A.join(
      [
        "[beep-cli] quality:coverage: bun run beep ci lane coverage",
        "Error: spawn failed on unix socket /tmp/docgen.sock",
        "[beep-cli] quality:coverage: failed in 91000ms",
      ],
      "\n"
    );

    assertNone(knownSubLaneRemediationFromLaneOutput(fullProofOutput, "quality:coverage", siblings));
    assertNone(knownSubLaneRemediationFromLaneOutput(unixNoise, "quality:coverage", siblings));
    assertSome(knownSubLaneRemediationFromLaneOutput(fullProofOutput, "quality:security", siblings), OSV_HINT);
  });
});
