import {
  CI_LANE_ID_VALUES,
  CiLaneRunOptions,
  ciLaneFailurePolicy,
  ciLaneStepsForTesting,
  runCiLaneSteps,
} from "@beep/repo-cli/commands/Ci";
import {
  LintPolicyAffectedTargets,
  PREBUILT_DOCS_OXLINT_CONFIG,
  QualityTaskGroupFailed,
  QualityTaskStep,
  rootLintPolicyStagesForTesting,
} from "@beep/repo-cli/test/Quality";
import { it } from "@beep/test-runner";
import { describe, expect, layer } from "@effect/vitest";
import { assertSome, assertTrue } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import { pipe } from "effect/Function";
import * as Layer from "effect/Layer";
import * as O from "effect/Option";
import * as Path from "effect/Path";
import * as P from "effect/Predicate";
import * as R from "effect/Record";
import * as S from "effect/Schema";
import * as Str from "effect/String";
import * as TestConsole from "effect/testing/TestConsole";
import { NodeTestLayer } from "./support/CommandTest.ts";
import { parseWorkflowYaml, yamlAt } from "./support/WorkflowYaml.ts";
import type { CiLaneId } from "@beep/repo-cli/commands/Ci";

const REPO_ROOT = "/repo";
const SHADCN_TASK = "lint:shadcn";
const SHADCN_STEP = "ci:repo-sanity:shadcn";
const STAMP_FLAG = "--stamp-only";
const STAMP_STEP = "ci:repo-sanity:check-census-stamp";
const HOME_PATHS_LAW = "private-home-paths";
const HOME_PATHS_TASK = "lint:private-home-paths";
const OXLINT_TASK = "lint:oxlint";
const DECISIONS_TASK = "lint:decisions";
const MARKER_FILE = "target-ran.txt";
const isQualityTaskGroupFailed = S.is(QualityTaskGroupFailed);

const checkWorkflowText = import.meta.glob<string>("../../../../../.github/workflows/check.yml", {
  eager: true,
  import: "default",
  query: "?raw",
});

const readCheckWorkflow = (): unknown => pipe(R.values(checkWorkflowText), A.head, O.getOrThrow, parseWorkflowYaml);

const isText = S.is(S.String);
const isLaneId = (value: unknown): value is CiLaneId => isText(value) && A.contains(CI_LANE_ID_VALUES, value);

const repoSanityOptions = CiLaneRunOptions.make({
  affected: false,
  base: "origin/main",
  head: "HEAD",
  summarize: false,
  mode: "affected",
  to: "HEAD",
  last: false,
  validateEnvelopes: false,
});

const runsShadcn = (step: QualityTaskStep): boolean => A.contains(step.args, SHADCN_TASK);
const runsCensusStamp = (step: QualityTaskStep): boolean =>
  A.contains(step.args, "check-census") && A.contains(step.args, STAMP_FLAG);

type HostedOwner = { readonly owner: string; readonly event: string };

// Every place a hosted job could run a check: a check.yml job's CiLane body
// (per event shape) where a step satisfies `runs`, or a literal `run:` script
// containing `scriptNeedle`.
const checkWorkflowOwners = (
  workflow: unknown,
  runs: (step: QualityTaskStep) => boolean,
  scriptNeedle: string
): ReadonlyArray<HostedOwner> => {
  const jobs = yamlAt(workflow, ["jobs"]);
  assertTrue(P.isObject(jobs));
  return A.flatMap(R.keys(jobs as Record<string, unknown>), (job) => {
    const laneId = yamlAt(workflow, ["jobs", job, "env", "BEEP_CI_LANE_ID"]);
    const laneOwners = isLaneId(laneId)
      ? A.flatMap(
          [
            ["pull_request", repoSanityOptions],
            ["push", repoSanityOptions],
          ] as const,
          ([event, options]) =>
            A.some(ciLaneStepsForTesting(REPO_ROOT, laneId, options), runs)
              ? [{ owner: `check.yml#${job}`, event }]
              : []
        )
      : [];
    const steps = yamlAt(workflow, ["jobs", job, "steps"]);
    const scriptOwners = A.some(A.isArray(steps) ? steps : [], (step) => {
      const script = yamlAt(step, ["run"]);
      return isText(script) && Str.includes(scriptNeedle)(script);
    })
      ? [{ owner: `check.yml#${job}:run`, event: "any" }]
      : [];
    return [...laneOwners, ...scriptOwners];
  });
};

const turboTaskNames = (step: QualityTaskStep): ReadonlyArray<string> =>
  A.takeWhile(A.drop(step.args, 2), (arg) => !Str.startsWith("--")(arg));

const shadcnInLintPolicy = (step: QualityTaskStep): boolean =>
  A.contains(turboTaskNames(step), SHADCN_TASK) || runsShadcn(step);

// The hosted Lint Policy plan in both scopes: full (no targets) and changed.
const lintPolicyOwners = (
  runs: (step: QualityTaskStep) => boolean,
  requiredContexts: ReadonlyArray<string> = []
): ReadonlyArray<HostedOwner> =>
  A.flatMap(
    [
      ["full", {}],
      ["unprobed", { base: "origin/main" }],
      [
        "changed",
        {
          base: "origin/main",
          targets: LintPolicyAffectedTargets.make({
            jsdoc: ["packages/a"],
            deprecatedApis: ["packages/a"],
            laws: ["packages/a"],
          }),
        },
      ],
    ] as const,
    ([scope, options]) =>
      A.some(
        A.flatten(
          rootLintPolicyStagesForTesting(REPO_ROOT, {
            hosted: true,
            docsConfig: PREBUILT_DOCS_OXLINT_CONFIG,
            requiredContexts,
            ...options,
          })
        ),
        runs
      )
        ? [{ owner: `lint-policy:${scope}`, event: "any" }]
        : []
  );

describe("one hosted lint:shadcn owner (PERIH-02)", () => {
  it("runs lint:shadcn in exactly one hosted job, Repo Sanity, on pull requests and pushes", () => {
    const workflow = readCheckWorkflow();
    const owners = [...checkWorkflowOwners(workflow, runsShadcn, SHADCN_TASK), ...lintPolicyOwners(shadcnInLintPolicy)];
    expect(owners).toEqual([
      { owner: "check.yml#verify", event: "pull_request" },
      { owner: "check.yml#verify", event: "push" },
    ]);
    expect(yamlAt(workflow, ["jobs", "verify", "name"])).toBe("Repo Sanity");
    expect(yamlAt(workflow, ["jobs", "verify", "env", "BEEP_CI_LANE_ID"])).toBe("repo-sanity");
  });

  it("keeps no Shadcn Lint job or lane arm in check.yml", () => {
    const workflow = readCheckWorkflow();
    expect(yamlAt(workflow, ["jobs", "shadcn-lint"])).toBeUndefined();
    const steps = yamlAt(workflow, ["jobs", "verify", "steps"]);
    assertTrue(A.isArray(steps));
    const scripts = A.filter(
      A.map(steps, (step) => yamlAt(step, ["run"])),
      isText
    );
    expect(A.some(scripts, Str.includes("shadcn-lint"))).toBe(false);
  });

  // A separate check.yml step that fails before "Run verification lane" skips
  // the whole lane body. Workflow policy therefore runs inside the body.
  it("runs workflow policy inside the Repo Sanity body, ahead of the shadcn step", () => {
    const workflow = readCheckWorkflow();
    const steps = yamlAt(workflow, ["jobs", "verify", "steps"]);
    assertTrue(A.isArray(steps));
    const scripts = A.filter(
      A.map(steps, (step) => yamlAt(step, ["run"])),
      isText
    );
    expect(A.some(scripts, Str.includes("ci workflow-lint"))).toBe(false);
    const labels = A.map(ciLaneStepsForTesting(REPO_ROOT, "repo-sanity", repoSanityOptions), (step) => step.label);
    assertSome(
      A.findFirstIndex(labels, (label) => label === "ci:repo-sanity:workflow-lint"),
      0
    );
    expect(A.contains(labels, SHADCN_STEP)).toBe(true);
  });

  it("runs the Repo Sanity body under the collecting policy", () => {
    expect(ciLaneFailurePolicy("repo-sanity")).toBe("collect-all");
    expect(ciLaneFailurePolicy("jsdoc-ratchet")).toBe("fail-fast");
  });
});

describe("one hosted check-census stamp owner", () => {
  it("runs the compiler stamp check in exactly one hosted job, Repo Sanity, on pull requests and pushes", () => {
    const workflow = readCheckWorkflow();
    const owners = [
      ...checkWorkflowOwners(workflow, runsCensusStamp, STAMP_FLAG),
      ...lintPolicyOwners(runsCensusStamp),
    ];
    expect(owners).toEqual([
      { owner: "check.yml#verify", event: "pull_request" },
      { owner: "check.yml#verify", event: "push" },
    ]);
    // One step per body, under its own label, running the stamp check alone.
    const stampSteps = A.filter(ciLaneStepsForTesting(REPO_ROOT, "repo-sanity", repoSanityOptions), runsCensusStamp);
    expect(A.map(stampSteps, (step) => step.label)).toEqual([STAMP_STEP]);
    expect(A.map(stampSteps, (step) => [...step.args])).toEqual([
      ["run", "beep", "quality", "check-census", STAMP_FLAG],
    ]);
  });

  // A documentation-only diff can move neither the baseline nor the compiler.
  it("keeps the stamp check off the documentation path", () => {
    const docsBody = ciLaneStepsForTesting(
      REPO_ROOT,
      "repo-sanity",
      CiLaneRunOptions.make({ ...repoSanityOptions, docsOnly: true })
    );
    expect(A.some(docsBody, runsCensusStamp)).toBe(false);
  });
});

describe("one hosted home path law owner", () => {
  const runsHomePaths = (step: QualityTaskStep): boolean =>
    A.contains(step.args, HOME_PATHS_LAW) || A.contains(turboTaskNames(step), HOME_PATHS_TASK);
  const runsOxlint = (step: QualityTaskStep): boolean => A.contains(turboTaskNames(step), OXLINT_TASK);
  const runsDecisions = (step: QualityTaskStep): boolean => A.contains(turboTaskNames(step), DECISIONS_TASK);
  const everyPolicyScope = [
    { owner: "lint-policy:full", event: "any" },
    { owner: "lint-policy:unprobed", event: "any" },
    { owner: "lint-policy:changed", event: "any" },
  ];
  const docsOnlyBody = ciLaneStepsForTesting(
    REPO_ROOT,
    "repo-sanity",
    CiLaneRunOptions.make({ ...repoSanityOptions, docsOnly: true })
  );

  it("runs the law in Repo Sanity alone while the ruleset requires that lane", () => {
    expect([
      ...checkWorkflowOwners(readCheckWorkflow(), runsHomePaths, HOME_PATHS_LAW),
      ...lintPolicyOwners(runsHomePaths, ["Repo Sanity"]),
    ]).toEqual([
      { owner: "check.yml#verify", event: "pull_request" },
      { owner: "check.yml#verify", event: "push" },
    ]);
  });

  it("scans the whole tracked tree in the full body and in the documentation body", () => {
    const bodies = [ciLaneStepsForTesting(REPO_ROOT, "repo-sanity", repoSanityOptions), docsOnlyBody];
    A.forEach(bodies, (body) => {
      expect(A.map(A.filter(body, runsHomePaths), (step) => [...step.args])).toEqual([
        ["run", "beep", "laws", HOME_PATHS_LAW, "--check"],
      ]);
    });
  });

  it("keeps the law in every hosted Lint Policy scope when the ruleset does not require Repo Sanity", () => {
    expect(lintPolicyOwners(runsHomePaths)).toEqual(everyPolicyScope);
    expect(lintPolicyOwners(runsHomePaths, ["Lint", "JSDoc Ratchet"])).toEqual(everyPolicyScope);
  });

  it("runs oxlint in the code body of Repo Sanity and in every Lint Policy scope", () => {
    const codeBody = ciLaneStepsForTesting(REPO_ROOT, "repo-sanity", repoSanityOptions);
    expect(A.map(A.filter(codeBody, runsOxlint), (step) => step.label)).toEqual([OXLINT_TASK]);
    expect(A.some(docsOnlyBody, runsOxlint)).toBe(false);
    expect(lintPolicyOwners(runsOxlint, ["Repo Sanity"])).toEqual(everyPolicyScope);
  });

  it("checks decision pointers in the code body of Repo Sanity", () => {
    const codeBody = ciLaneStepsForTesting(REPO_ROOT, "repo-sanity", repoSanityOptions);
    expect(A.map(A.filter(codeBody, runsDecisions), (step) => step.label)).toEqual([DECISIONS_TASK]);
  });
});

const testLayer = Layer.mergeAll(NodeTestLayer, TestConsole.layer);

// `beep ci lane repo-sanity` hands its planned body to runCiLaneSteps. Replay
// the real body's labels through that runner with every step before `label`
// red, and prove the `label` step still ran and the run collected every earlier red.
const replayWithEarlierReds = Effect.fn("RepoSanityOwnersTest.replayWithEarlierReds")(function* (label: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const dir = yield* fs.makeTempDirectoryScoped({ prefix: "repo-sanity-mask-" });
  const marker = path.join(dir, MARKER_FILE);
  const body = ciLaneStepsForTesting(REPO_ROOT, "repo-sanity", repoSanityOptions);
  const targetIndex = O.getOrThrow(A.findFirstIndex(body, (step) => step.label === label));
  expect(targetIndex).toBeGreaterThan(0);
  const replay = A.map(A.take(body, targetIndex + 1), (step, index) =>
    QualityTaskStep.make({
      label: step.label,
      command: "bun",
      // Each step runs in `dir`, so the marker is written by relative path.
      args: ["-e", index === targetIndex ? `await Bun.write("${MARKER_FILE}", "yes")` : "process.exit(3)"],
      cwd: dir,
    })
  );
  const exit = yield* Effect.exit(runCiLaneSteps("repo-sanity", replay));
  const targetRan = yield* fs.exists(marker);
  expect(targetRan).toBe(true);
  // A success leaves no failure, which the guard below rejects.
  const failure = exit.pipe(Exit.match({ onSuccess: () => undefined, onFailure: Cause.squash }));
  assertTrue(isQualityTaskGroupFailed(failure));
  expect(A.map(failure.failures, (step) => step.label)).toEqual(A.map(A.take(body, targetIndex), (step) => step.label));
});

const neighbourScript = (label: string, { awaited, allowed }: { readonly awaited: number; readonly allowed: number }) =>
  A.join(
    [
      "const count = (names) => [...new Bun.Glob(names).scanSync('.')].length;",
      `const mark = (moment) => Bun.write(moment + '-${label}'.replace(':', '-'), 'yes');`,
      `console.log('${label} opens');`,
      "await mark('started');",
      `if (count('started-*') - count('ended-*') > ${allowed}) process.exit(5);`,
      `for (let tries = 0; count('started-*') < ${awaited}; tries += 1) {`,
      "  if (tries > 2000) process.exit(4);",
      "  await Bun.sleep(10);",
      "}",
      `console.log('${label} closes');`,
      "await mark('ended');",
    ],
    "\n"
  );

const stepsWatchingTheirNeighbours = Effect.fn("RepoSanityOwnersTest.stepsWatchingTheirNeighbours")(function* (
  name: string,
  neighbours: { readonly awaited: number; readonly allowed: number }
) {
  const fs = yield* FileSystem.FileSystem;
  const dir = yield* fs.makeTempDirectoryScoped({ prefix: `repo-sanity-${name}-` });
  const steps = A.makeBy(6, (index) =>
    QualityTaskStep.make({
      label: `${name}:${index}`,
      command: "bun",
      args: ["-e", neighbourScript(`${name}:${index}`, neighbours)],
      cwd: dir,
    })
  );
  return { dir, steps };
});

layer(testLayer, { timeout: "60 seconds" })("Repo Sanity step masking (PERIH-02)", (it) => {
  it.effect("runs the shadcn step after every earlier Repo Sanity step fails", () =>
    replayWithEarlierReds(SHADCN_STEP)
  );

  it.effect("runs the check-census stamp step after every earlier Repo Sanity step fails", () =>
    replayWithEarlierReds(STAMP_STEP)
  );

  it.effect("runs three steps at a time and prints each step's output as one block", () =>
    Effect.gen(function* () {
      const { dir, steps } = yield* stepsWatchingTheirNeighbours("abreast", { awaited: 3, allowed: 3 });
      yield* runCiLaneSteps("repo-sanity", steps);
      const lines = yield* TestConsole.logLines;
      const printed = A.join(A.filter(lines, isText), "\n");
      A.forEach(steps, ({ label }) => {
        expect(printed).toContain(`[beep-cli] ${label} output:\n${label} opens\n${label} closes`);
      });
      const fs = yield* FileSystem.FileSystem;
      const left = yield* fs.readDirectory(dir);
      expect(A.filter(left, Str.startsWith("ended-"))).toHaveLength(steps.length);
    })
  );

  it.effect("runs one step at a time in plan order when serial", () =>
    Effect.gen(function* () {
      const { steps } = yield* stepsWatchingTheirNeighbours("serial", { awaited: 1, allowed: 1 });
      yield* runCiLaneSteps("repo-sanity", steps, true);
      const lines = yield* TestConsole.logLines;
      const finished = A.filter(A.filter(lines, isText), (line) => /^\[beep-cli\] serial:\d: ok in /u.test(line));
      expect(A.map(finished, Str.replace(/^\[beep-cli\] (\S+): .*$/u, "$1"))).toEqual(
        A.map(steps, (step) => step.label)
      );
    })
  );

  // The contrast: the same runner stops a fail-fast lane at its first red, so
  // the collecting result above comes from Repo Sanity's policy, not the runner.
  it.effect("stops a fail-fast lane at its first red step", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const dir = yield* fs.makeTempDirectoryScoped({ prefix: "jsdoc-ratchet-stop-" });
      const steps = [
        QualityTaskStep.make({ label: "scan", command: "bun", args: ["-e", "process.exit(3)"], cwd: dir }),
        QualityTaskStep.make({
          label: "compare",
          command: "bun",
          args: ["-e", `await Bun.write("${MARKER_FILE}", "yes")`],
          cwd: dir,
        }),
      ];
      const exit = yield* Effect.exit(runCiLaneSteps("jsdoc-ratchet", steps));
      const failed = Exit.isFailure(exit);
      assertTrue(failed);
      const compareRan = yield* fs.exists(path.join(dir, MARKER_FILE));
      expect(compareRan).toBe(false);
    })
  );
});
