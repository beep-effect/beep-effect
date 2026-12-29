import {
  decideMergeGate,
  MERGE_GATE_OWNER_HOLD_LABEL,
  MERGE_GATE_S11_DEFAULT_ATTRIBUTION,
  MERGE_GATE_UNBLOCKS_MAIN_LABEL,
  MergeGateBaseEvidence,
  MergeGateBaseRuns,
  MergeGateCheckAtMerge,
  MergeGateHold,
  MergeGateInput,
  MergeGateOptions,
  MergeGateRead,
  MergeGateTolerance,
  mergeGateHolds,
  parseMergeGateTolerance,
  renderMergeGateDecision,
} from "@beep/repo-cli/commands/Pr/internal/MergeDecision";
import { MergeGateCheckRun, mergeGateGoodConclusion } from "@beep/repo-cli/commands/Pr/internal/MergeGate.schemas";
import {
  YeetReviewWindowElapsed,
  YeetReviewWindowOpen,
  YeetReviewWindowUnknown,
} from "@beep/repo-cli/commands/Pr/internal/ReviewWindow";
import {
  SquashCommitlintFail,
  SquashCommitlintOffendingLine,
  SquashCommitlintPass,
  SquashCommitlintReport,
  SquashCommitlintUnavailable,
  SquashCommitMessage,
} from "@beep/repo-cli/commands/Pr/internal/SquashCommitlint";
import {
  HeadSuiteCheck,
  headWorkflowSuites,
  hiddenRequiredChecks,
  RequiredShadowInput,
  SHADOWED_REQUIRED_REMEDY,
} from "@beep/repo-cli/commands/Pr/internal/SuiteShadow";
import { GithubWorkflowRunRecord } from "@beep/repo-cli/test/SharedInternals";
import { describe, expect, it } from "@effect/vitest";
import { assertInclude, assertNone, assertSome, assertTrue } from "@effect/vitest/utils";
import * as A from "effect/Array";
import * as DateTime from "effect/DateTime";
import { flow } from "effect/Function";
import * as O from "effect/Option";
import * as Str from "effect/String";
import checkRunsFixture from "./fixtures/yeet-merge-gate/check-runs.json" with { type: "json" };
import checkSuitesFixture from "./fixtures/yeet-merge-gate/check-suites.json" with { type: "json" };
import pullFixture from "./fixtures/yeet-merge-gate/pull.json" with { type: "json" };
import rulesFixture from "./fixtures/yeet-merge-gate/rules.json" with { type: "json" };
import timelineFixture from "./fixtures/yeet-merge-gate/timeline.json" with { type: "json" };
import {
  ADMITTED_SUITE,
  admittedSuite,
  CHECK_SUITE,
  checkSuite,
  HEAVY_ADMIT_WORKFLOW,
  LIVE_SUITE,
  liveSuite,
  pr3133Suites,
  SHADOWED_CONTEXTS,
  SKIPPED_RUN,
  SKIPPED_SUITE,
  skippedSuite,
  skippedSuiteChecks,
  suiteOfCheck,
  workflowSuite,
} from "./support/ShadowedSuites.ts";

const headSha = pullFixture.head.sha;
const requiredContexts = A.flatMap(rulesFixture, (rule) =>
  A.map(rule.parameters.required_status_checks, (check) => check.context)
);
const fixtureRuns = A.map(checkRunsFixture.check_runs, (run) =>
  MergeGateCheckRun.make({ id: run.id, name: run.name, status: run.status, conclusion: run.conclusion })
);
const readyAtIso = timelineFixture[0]?.created_at ?? "2026-10-06T08:00:52Z";
const suiteInstants = A.map(checkSuitesFixture.check_suites, (suite) => suite.created_at);
const pushedAtIso = A.sort(suiteInstants, Str.Order)[0] ?? readyAtIso;
const anchoredAt = DateTime.makeUnsafe(pushedAtIso > readyAtIso ? pushedAtIso : readyAtIso);
const windowMs = 20 * 60 * 1000;
const elapsedWindow = YeetReviewWindowElapsed.make({
  anchor: "head-push",
  anchoredAt: DateTime.formatIso(anchoredAt),
  windowMs,
});
const openWindow = YeetReviewWindowOpen.make({
  anchor: "head-push",
  anchoredAt: DateTime.formatIso(anchoredAt),
  remainingMs: 5 * 60 * 1000,
  windowMs,
});
const windowClosed = DateTime.add(anchoredAt, { minutes: 21 });

const squashMessage = SquashCommitMessage.make({ header: `${pullFixture.title} (#${pullFixture.number})`, body: "" });
const squashPass = SquashCommitlintReport.make({ message: squashMessage, verdict: SquashCommitlintPass.make({}) });
const longBullet = `* ${"docs(agent-pool-doctrine): gate the Claude chain Codex step on ordinaryUsageAllowed (review round 2)"}`;
const squashFail = SquashCommitlintReport.make({
  message: SquashCommitMessage.make({ ...squashMessage, body: `* fix(x): one\n\n${longBullet}\n\n---------` }),
  verdict: SquashCommitlintFail.make({
    rules: ["footer-max-line-length"],
    offendingLines: [SquashCommitlintOffendingLine.make({ line: 5, length: 102, text: longBullet })],
  }),
});
const squashUnavailable = SquashCommitlintReport.make({
  message: squashMessage,
  verdict: SquashCommitlintUnavailable.make({ detail: "bunx commitlint could not run: spawn ENOENT" }),
});

// The base evidence: the merge-base commit of base...head and the base tip, with
// their check runs. By default the PR is up to date (one commit) and green, so a
// red on the head is the PR's own unless a test says otherwise.
const mergeBaseSha = "2c1cb448ba000000000000000000000000000000";
const baseTipSha = "7a7a7a7a7a000000000000000000000000000000";
const baseRunId = (id: number) => id - 1_000_000;
const greenBaseRuns = MergeGateBaseRuns.make({
  sha: mergeBaseSha,
  checkRuns: A.map(fixtureRuns, (run) => MergeGateCheckRun.make({ ...run, id: baseRunId(run.id) })),
});
const upToDate = (base: MergeGateBaseRuns) => MergeGateBaseEvidence.make({ mergeBase: base, baseTip: base });
const greenBase = upToDate(greenBaseRuns);
const runsRedOn = (base: MergeGateBaseRuns, names: ReadonlyArray<string>) =>
  MergeGateBaseRuns.make({
    ...base,
    checkRuns: A.map(base.checkRuns, (run) =>
      A.contains(names, run.name) ? MergeGateCheckRun.make({ ...run, conclusion: "failure" }) : run
    ),
  });
// The same checks red on the one base commit: the reds the PR inherited.
const baseRedOn = (...names: ReadonlyArray<string>) => O.some(upToDate(runsRedOn(greenBaseRuns, names)));
const baseRunIdOf = (name: string) => baseRunId(O.getOrThrow(A.findFirst(fixtureRuns, (run) => run.name === name)).id);

const read = (overrides: Partial<Parameters<typeof MergeGateRead.make>[0]> = {}) =>
  MergeGateRead.make({
    prNumber: pullFixture.number,
    title: pullFixture.title,
    headSha,
    draft: false,
    mergeableState: "clean",
    labels: [],
    attributedChecks: [],
    requiredContexts: O.some(requiredContexts),
    checkRuns: fixtureRuns,
    baseRuns: O.some(greenBase),
    window: elapsedWindow,
    unresolvedThreads: O.some(0),
    squashCommitlint: squashPass,
    readAt: windowClosed,
    ...overrides,
  });

const options = (overrides: Partial<Parameters<typeof MergeGateOptions.make>[0]> = {}): MergeGateOptions =>
  MergeGateOptions.make({
    wantSha: Str.slice(0, 10)(headSha),
    now: windowClosed,
    tolerate: [],
    forceWindow: false,
    relaxed: false,
    ...overrides,
  });

const holdReason = (decision: ReturnType<typeof decideMergeGate>) =>
  decision._tag === "hold" ? decision.reason : "merge";

const withRun = (name: string, patch: Partial<{ status: string; conclusion: string | null; id: number }>) =>
  A.map(fixtureRuns, (run) => (run.name === name ? MergeGateCheckRun.make({ ...run, ...patch }) : run));

describe("yeet merge-gate decision", () => {
  it("carries the exact linted header and body into the admitted merge decision", () => {
    const message = SquashCommitMessage.make({ ...squashMessage, body: "* A folded historical subject\ncontinued.\n" });
    const decision = decideMergeGate(
      MergeGateInput.make({
        read: read({ squashCommitlint: SquashCommitlintReport.make({ ...squashPass, message }) }),
        options: options(),
      })
    );
    expect(decision._tag).toBe("merge");
    if (decision._tag === "merge") {
      expect(decision.commitTitle).toBe(message.header);
      expect(decision.commitMessage).toBe(message.body);
    }
  });

  it("merges the recorded green PR once the window elapsed and threads are zero", () => {
    const decision = decideMergeGate(MergeGateInput.make({ read: read(), options: options() }));
    expect(decision._tag).toBe("merge");
    if (decision._tag === "merge") {
      expect(decision.headSha).toBe(headSha);
      expect(decision.commitTitle).toBe(`${pullFixture.title} (#${pullFixture.number})`);
      expect(decision.windowAgeSeconds).toBeGreaterThanOrEqual(20 * 60);
      expect(decision.tolerated).toHaveLength(0);
    }
  });

  it("refuses when the head moved since the caller looked", () => {
    expect(
      holdReason(decideMergeGate(MergeGateInput.make({ read: read(), options: options({ wantSha: "0000000000" }) })))
    ).toBe("head-moved");
  });

  it("refuses a draft and a conflicting PR before reading any check", () => {
    expect(holdReason(decideMergeGate(MergeGateInput.make({ read: read({ draft: true }), options: options() })))).toBe(
      "draft"
    );
    expect(
      holdReason(decideMergeGate(MergeGateInput.make({ read: read({ mergeableState: "dirty" }), options: options() })))
    ).toBe("conflicting");
  });

  it("holds an owner-held PR as owner-hold, with every check green", () => {
    const decision = decideMergeGate(
      MergeGateInput.make({
        read: read({ labels: ["ready-for-heavy", MERGE_GATE_OWNER_HOLD_LABEL] }),
        options: options(),
      })
    );
    expect(holdReason(decision)).toBe("owner-hold");
    expect(renderMergeGateDecision(decision)).toContain("labelled owner-merge-hold");
  });

  it("names every reason, starting with the one it decides by, and no pending check as red", () => {
    const input = MergeGateInput.make({
      read: read({
        draft: true,
        window: openWindow,
        checkRuns: withRun("Lint", { status: "in_progress", conclusion: null }),
      }),
      options: options(),
    });
    const holds = mergeGateHolds(input);
    expect(A.map(holds, (hold) => hold.reason)).toEqual(["draft", "required-pending", "review-window-open"]);
    expect(holds[0]).toEqual(decideMergeGate(input));
  });

  it("names no reason when it merges", () => {
    expect(mergeGateHolds(MergeGateInput.make({ read: read(), options: options() }))).toEqual([]);
  });

  it("holds on squash-commitlint when the predicted squash message fails the repo's commitlint (ep47)", () => {
    const decision = decideMergeGate(
      MergeGateInput.make({ read: read({ squashCommitlint: squashFail }), options: options() })
    );
    expect(holdReason(decision)).toBe("squash-commitlint");
    const line = renderMergeGateDecision(decision);
    expect(line).toMatch(/^#1459 HOLD squash-commitlint: footer-max-line-length at line 5 \(102 chars\): "\* docs/u);
    expect(line).toContain("98 chars or fewer");
  });

  it("holds on squash-commitlint when commitlint gave no verdict, and in relaxed mode too", () => {
    for (const relaxed of [false, true]) {
      const decision = decideMergeGate(
        MergeGateInput.make({ read: read({ squashCommitlint: squashUnavailable }), options: options({ relaxed }) })
      );
      expect(holdReason(decision)).toBe("squash-commitlint");
      expect(renderMergeGateDecision(decision)).toContain("never a pass");
    }
    expect(
      holdReason(
        decideMergeGate(
          MergeGateInput.make({ read: read({ squashCommitlint: squashFail }), options: options({ relaxed: true }) })
        )
      )
    ).toBe("squash-commitlint");
  });

  it("the squash-commitlint hold comes after the structural holds and before the checks", () => {
    expect(
      holdReason(
        decideMergeGate(
          MergeGateInput.make({ read: read({ squashCommitlint: squashFail, draft: true }), options: options() })
        )
      )
    ).toBe("draft");
    expect(
      holdReason(
        decideMergeGate(
          MergeGateInput.make({
            read: read({ squashCommitlint: squashFail, checkRuns: withRun("Lint", { conclusion: "failure" }) }),
            options: options(),
          })
        )
      )
    ).toBe("squash-commitlint");
  });

  it("fails closed when the base ruleset could not be read", () => {
    expect(
      holdReason(
        decideMergeGate(MergeGateInput.make({ read: read({ requiredContexts: O.none() }), options: options() }))
      )
    ).toBe("required-contexts-unknown");
  });

  it("fails closed when the ruleset requires no checks, even with no check runs at all", () => {
    for (const checkRuns of [fixtureRuns, []]) {
      const decision = decideMergeGate(
        MergeGateInput.make({ read: read({ requiredContexts: O.some([]), checkRuns }), options: options() })
      );
      expect(holdReason(decision)).toBe("required-contexts-unknown");
      expect(renderMergeGateDecision(decision)).toContain("no CI evidence");
    }
  });

  it("holds while a required context is unregistered, pending, or red", () => {
    const unregistered = A.filter(fixtureRuns, (run) => run.name !== "Lint");
    expect(
      holdReason(decideMergeGate(MergeGateInput.make({ read: read({ checkRuns: unregistered }), options: options() })))
    ).toBe("required-pending");
    expect(
      holdReason(
        decideMergeGate(
          MergeGateInput.make({
            read: read({ checkRuns: withRun("Lint", { status: "in_progress", conclusion: null }) }),
            options: options(),
          })
        )
      )
    ).toBe("required-pending");
    expect(
      holdReason(
        decideMergeGate(
          MergeGateInput.make({
            read: read({ checkRuns: withRun("Lint", { conclusion: "failure" }) }),
            options: options(),
          })
        )
      )
    ).toBe("required-red");
  });

  it("reads the newest run per check name so a superseded red does not hold", () => {
    const lint = A.findFirst(fixtureRuns, (run) => run.name === "Lint");
    lint.pipe(O.isSome, assertTrue);
    if (O.isNone(lint)) return;
    const superseded = MergeGateCheckRun.make({ ...lint.value, id: lint.value.id - 1, conclusion: "failure" });
    expect(
      decideMergeGate(
        MergeGateInput.make({ read: read({ checkRuns: A.append(fixtureRuns, superseded) }), options: options() })
      )._tag
    ).toBe("merge");
  });

  it("never tolerates a non-required red or pending check by name alone", () => {
    const coverage = "Heavy / Coverage Regression";
    expect(requiredContexts).not.toContain(coverage);
    expect(
      holdReason(
        decideMergeGate(
          MergeGateInput.make({
            read: read({ checkRuns: withRun(coverage, { conclusion: "failure" }) }),
            options: options(),
          })
        )
      )
    ).toBe("red");
    expect(
      holdReason(
        decideMergeGate(
          MergeGateInput.make({
            read: read({ checkRuns: withRun(coverage, { status: "queued", conclusion: null }) }),
            options: options(),
          })
        )
      )
    ).toBe("pending");
  });

  it("merges over an attributed non-required red and echoes the attribution", () => {
    const coverage = "Heavy / Coverage Regression";
    const tolerance = MergeGateTolerance.make({
      check: coverage,
      attribution: "inherited: red on main since 2c1cb448ba",
    });
    const decision = decideMergeGate(
      MergeGateInput.make({
        read: read({ checkRuns: withRun(coverage, { conclusion: "failure" }) }),
        options: options({ tolerate: [tolerance] }),
      })
    );
    expect(decision._tag).toBe("merge");
    if (decision._tag === "merge") expect(decision.tolerated).toEqual([tolerance]);
    expect(renderMergeGateDecision(decision)).toContain("inherited: red on main since 2c1cb448ba");
  });

  it("an attributed tolerance never covers a required context", () => {
    const tolerance = MergeGateTolerance.make({ check: "Lint", attribution: "flake" });
    expect(
      holdReason(
        decideMergeGate(
          MergeGateInput.make({
            read: read({ checkRuns: withRun("Lint", { conclusion: "failure" }) }),
            options: options({ tolerate: [tolerance] }),
          })
        )
      )
    ).toBe("required-red");
  });

  it("holds while the review window is open and prints the time left", () => {
    const decision = decideMergeGate(MergeGateInput.make({ read: read({ window: openWindow }), options: options() }));
    expect(holdReason(decision)).toBe("review-window-open");
    expect(renderMergeGateDecision(decision)).toMatch(/min/u);
  });

  it("holds when the review window could not be established", () => {
    const unknown = YeetReviewWindowUnknown.make({ reason: "the timeline could not be read" });
    const decision = decideMergeGate(MergeGateInput.make({ read: read({ window: unknown }), options: options() }));
    expect(holdReason(decision)).toBe("review-window-unknown");
    expect(renderMergeGateDecision(decision)).toContain("timeline could not be read");
  });

  it("the window override merges inside the window but still re-reads threads and never an unknown window", () => {
    expect(
      decideMergeGate(
        MergeGateInput.make({ read: read({ window: openWindow }), options: options({ forceWindow: true }) })
      )._tag
    ).toBe("merge");
    expect(
      holdReason(
        decideMergeGate(
          MergeGateInput.make({
            read: read({ window: openWindow, unresolvedThreads: O.some(2) }),
            options: options({ forceWindow: true }),
          })
        )
      )
    ).toBe("threads-unresolved");
    const unknown = YeetReviewWindowUnknown.make({ reason: "no check suite yet" });
    expect(
      holdReason(
        decideMergeGate(
          MergeGateInput.make({ read: read({ window: unknown }), options: options({ forceWindow: true }) })
        )
      )
    ).toBe("review-window-unknown");
  });

  it("a forced merge over a window with an unparseable anchor reports a zero age", () => {
    const decision = decideMergeGate(
      MergeGateInput.make({
        read: read({ window: YeetReviewWindowOpen.make({ ...openWindow, anchoredAt: "not-an-instant" }) }),
        options: options({ forceWindow: true }),
      })
    );
    expect(decision._tag === "merge" ? decision.windowAgeSeconds : -1).toBe(0);
  });

  it("holds when the thread count is unknown", () => {
    expect(
      holdReason(
        decideMergeGate(MergeGateInput.make({ read: read({ unresolvedThreads: O.none() }), options: options() }))
      )
    ).toBe("threads-unknown");
  });

  it("parses --tolerate as <check>=<attribution> and rejects the rest", () => {
    parseMergeGateTolerance("Heavy / Coverage Regression=inherited: main red").pipe(O.isSome, assertTrue);
    assertNone(parseMergeGateTolerance("Heavy / Coverage Regression"));
    assertNone(parseMergeGateTolerance("=no check"));
    assertNone(parseMergeGateTolerance("Lint="));
    const parsed = parseMergeGateTolerance("Vercel - app=rate limited: 'Deployment rate limited - retry in 2 hours'");
    assertSome(
      O.map(parsed, (tolerance) => tolerance.attribution),
      "rate limited: 'Deployment rate limited - retry in 2 hours'"
    );
  });

  it("renders holds and merges as one hand-off line", () => {
    expect(renderMergeGateDecision(MergeGateHold.make({ prNumber: 7, reason: "draft", detail: "still draft" }))).toBe(
      "#7 HOLD draft: still draft"
    );
    expect(renderMergeGateDecision(decideMergeGate(MergeGateInput.make({ read: read(), options: options() })))).toMatch(
      /^#1459 GATE-MET at 212fe39b4f/u
    );
  });
});

describe("yeet merge-gate --relaxed decision (S11)", () => {
  const coverage = "Heavy / Coverage Regression";
  const relaxed = (overrides: Partial<MergeGateOptions> = {}) => options({ relaxed: true, ...overrides });
  const atMergeOf = (decision: ReturnType<typeof decideMergeGate>) =>
    decision._tag === "merge" ? decision.atMerge : [];

  it("merges over an inherited required red and records the merge-base evidence as its attribution", () => {
    const decision = decideMergeGate(
      MergeGateInput.make({
        read: read({ checkRuns: withRun("Lint", { conclusion: "failure" }), baseRuns: baseRedOn("Lint") }),
        options: relaxed(),
      })
    );
    expect(decision._tag).toBe("merge");
    if (decision._tag === "merge") expect(decision.relaxed).toBe(true);
    expect(atMergeOf(decision)).toEqual([
      MergeGateCheckAtMerge.make({
        check: "Lint",
        state: "red",
        required: true,
        attribution: `inherited: run ${baseRunIdOf("Lint")} failure on merge-base 2c1cb448ba`,
      }),
    ]);
  });

  it("records the S11 default for an inherited red the merge-base never ran", () => {
    const decision = decideMergeGate(
      MergeGateInput.make({
        read: read({
          checkRuns: withRun("Lint", { conclusion: "failure" }),
          baseRuns: O.some(upToDate(MergeGateBaseRuns.make({ sha: mergeBaseSha, checkRuns: [] }))),
        }),
        options: relaxed(),
      })
    );
    expect(A.map(atMergeOf(decision), (entry) => entry.attribution)).toEqual([MERGE_GATE_S11_DEFAULT_ATTRIBUTION]);
  });

  it("uses the --tolerate attribution for a required red", () => {
    const attribution = "inherited: red on main since 2c1cb448ba, fix in #1477";
    const decision = decideMergeGate(
      MergeGateInput.make({
        read: read({ checkRuns: withRun("Lint", { conclusion: "failure" }) }),
        options: relaxed({ tolerate: [MergeGateTolerance.make({ check: "Lint", attribution })] }),
      })
    );
    expect(A.map(atMergeOf(decision), (entry) => entry.attribution)).toEqual([attribution]);
  });

  it("records a pending and an unregistered required context as pending", () => {
    const runs = A.filter(
      withRun("Lint", { status: "in_progress", conclusion: null }),
      (run) => run.name !== "Codegen Drift"
    );
    expect(requiredContexts).toContain("Codegen Drift");
    const decision = decideMergeGate(MergeGateInput.make({ read: read({ checkRuns: runs }), options: relaxed() }));
    expect(decision._tag).toBe("merge");
    expect(A.map(atMergeOf(decision), (entry) => [entry.check, entry.state, entry.required])).toEqual([
      ["Codegen Drift", "pending", true],
      ["Lint", "pending", true],
    ]);
  });

  it("orders required checks first, then by name, and keeps optional ones", () => {
    const runs = A.map(withRun(coverage, { conclusion: "failure" }), (run) =>
      run.name === "Lint" ? MergeGateCheckRun.make({ ...run, conclusion: "failure" }) : run
    );
    const decision = decideMergeGate(
      MergeGateInput.make({
        read: read({ checkRuns: runs, baseRuns: baseRedOn("Lint", coverage) }),
        options: relaxed(),
      })
    );
    expect(A.map(atMergeOf(decision), (entry) => [entry.check, entry.required])).toEqual([
      ["Lint", true],
      [coverage, false],
    ]);
  });

  it("still holds when not one required context has run on the head (no CI evidence)", () => {
    const decision = decideMergeGate(MergeGateInput.make({ read: read({ checkRuns: [] }), options: relaxed() }));
    expect(holdReason(decision)).toBe("required-pending");
    if (decision._tag === "hold") expect(decision.detail).toContain("never without CI evidence");
  });

  it("records nothing when every check is green, and nothing outside relaxed mode", () => {
    expect(atMergeOf(decideMergeGate(MergeGateInput.make({ read: read(), options: relaxed() })))).toEqual([]);
    const strict = decideMergeGate(
      MergeGateInput.make({
        read: read({ checkRuns: withRun(coverage, { conclusion: "failure" }) }),
        options: options({ tolerate: [MergeGateTolerance.make({ check: coverage, attribution: "inherited" })] }),
      })
    );
    expect(strict._tag === "merge" ? [strict.relaxed, strict.atMerge] : []).toEqual([false, []]);
  });

  it.each([
    ["a moved head", "head-moved", read(), { wantSha: "0000000000" }],
    ["a draft", "draft", read({ draft: true }), {}],
    ["an owner hold", "owner-hold", read({ labels: [MERGE_GATE_OWNER_HOLD_LABEL] }), {}],
    ["a base conflict", "conflicting", read({ mergeableState: "dirty" }), {}],
    ["an unreadable ruleset", "required-contexts-unknown", read({ requiredContexts: O.none() }), {}],
    ["a ruleset with no required checks", "required-contexts-unknown", read({ requiredContexts: O.some([]) }), {}],
    ["an open review window", "review-window-open", read({ window: openWindow }), {}],
    [
      "an unknown review window",
      "review-window-unknown",
      read({ window: YeetReviewWindowUnknown.make({ reason: "not read" }) }),
      {},
    ],
    ["an unresolved thread", "threads-unresolved", read({ unresolvedThreads: O.some(1) }), {}],
    ["an unknown thread count", "threads-unknown", read({ unresolvedThreads: O.none() }), {}],
  ] as const)("still holds on %s", (_name, reason, gateRead, overrides) => {
    const redRead = MergeGateRead.make({
      ...gateRead,
      checkRuns: withRun("Lint", { conclusion: "failure" }),
      baseRuns: baseRedOn("Lint"),
    });
    expect(holdReason(decideMergeGate(MergeGateInput.make({ read: redRead, options: relaxed(overrides) })))).toBe(
      reason
    );
  });

  it("renders a relaxed merge with its reds and pending checks", () => {
    const runs = A.filter(
      A.map(withRun("Lint", { conclusion: "failure" }), (run) =>
        run.name === coverage ? MergeGateCheckRun.make({ ...run, status: "queued", conclusion: null }) : run
      ),
      (run) => run.name !== "Codegen Drift"
    );
    const line = renderMergeGateDecision(
      decideMergeGate(
        MergeGateInput.make({
          read: read({ checkRuns: runs, baseRuns: baseRedOn("Lint") }),
          options: relaxed({ tolerate: [MergeGateTolerance.make({ check: coverage, attribution: "rate limited" })] }),
        })
      )
    );
    expect(line).toMatch(/^#1459 GATE-MET \(S11\) at 212fe39b4f \(window \d+s\)/u);
    expect(line).toContain(
      ` reds at merge: Lint [inherited: run ${baseRunIdOf("Lint")} failure on merge-base 2c1cb448ba]`
    );
    expect(line).toContain(
      ` pending at merge: Codegen Drift [${MERGE_GATE_S11_DEFAULT_ATTRIBUTION}]; ${coverage} [rate limited]`
    );
    expect(line).not.toContain("tolerated:");
  });
});

describe("yeet merge-gate --relaxed own versus inherited reds (S11, 2026-11-02)", () => {
  const relaxed = (overrides: Partial<MergeGateOptions> = {}) => options({ relaxed: true, ...overrides });
  const repoSanityRed = withRun("Repo Sanity", { conclusion: "failure" });
  const atMergeOf = (decision: ReturnType<typeof decideMergeGate>) =>
    decision._tag === "merge" ? decision.atMerge : [];

  it("holds on own-red when the required check is green on the merge-base commit", () => {
    const decision = decideMergeGate(
      MergeGateInput.make({ read: read({ checkRuns: repoSanityRed }), options: relaxed() })
    );
    expect(holdReason(decision)).toBe("own-red");
    expect(renderMergeGateDecision(decision)).toBe(
      `#1459 HOLD own-red: Repo Sanity (base run ${baseRunIdOf("Repo Sanity")} green at merge-base 2c1cb448ba)`
    );
    // The orchestrator loop ends on a HOLD whose line names no pending word.
    expect(renderMergeGateDecision(decision)).not.toMatch(/pending|window|not run/iu);
  });

  it("merges over a red inherited from main: red, pending or absent on the merge-base commit", () => {
    const red = decideMergeGate(
      MergeGateInput.make({
        read: read({ checkRuns: repoSanityRed, baseRuns: baseRedOn("Repo Sanity") }),
        options: relaxed(),
      })
    );
    expect(red._tag).toBe("merge");
    expect(A.map(atMergeOf(red), (entry) => [entry.check, entry.attribution])).toEqual([
      ["Repo Sanity", `inherited: run ${baseRunIdOf("Repo Sanity")} failure on merge-base 2c1cb448ba`],
    ]);
    const pendingBase = MergeGateBaseRuns.make({
      sha: mergeBaseSha,
      checkRuns: A.map(greenBaseRuns.checkRuns, (run) =>
        run.name === "Repo Sanity" ? MergeGateCheckRun.make({ ...run, status: "in_progress", conclusion: null }) : run
      ),
    });
    const pending = decideMergeGate(
      MergeGateInput.make({
        read: read({ checkRuns: repoSanityRed, baseRuns: O.some(upToDate(pendingBase)) }),
        options: relaxed(),
      })
    );
    expect(A.map(atMergeOf(pending), (entry) => entry.attribution)).toEqual([
      `inherited: run ${baseRunIdOf("Repo Sanity")} in_progress on merge-base 2c1cb448ba`,
    ]);
    const absentBase = MergeGateBaseRuns.make({
      sha: mergeBaseSha,
      checkRuns: A.filter(greenBaseRuns.checkRuns, (run) => run.name !== "Repo Sanity"),
    });
    expect(
      decideMergeGate(
        MergeGateInput.make({
          read: read({ checkRuns: repoSanityRed, baseRuns: O.some(upToDate(absentBase)) }),
          options: relaxed(),
        })
      )._tag
    ).toBe("merge");
  });

  it("names an absent merge-base run when the inherited red has a run only on the base tip", () => {
    const absentBase = MergeGateBaseRuns.make({
      ...greenBaseRuns,
      checkRuns: A.filter(greenBaseRuns.checkRuns, (run) => run.name !== "Repo Sanity"),
    });
    const evidence = MergeGateBaseEvidence.make({
      mergeBase: absentBase,
      baseTip: runsRedOn(MergeGateBaseRuns.make({ ...greenBaseRuns, sha: baseTipSha }), ["Repo Sanity"]),
    });
    const observed = read({ checkRuns: repoSanityRed, baseRuns: O.some(evidence) });
    const decision = decideMergeGate(MergeGateInput.make({ read: observed, options: relaxed() }));
    expect(decision._tag).toBe("merge");
    expect(A.map(atMergeOf(decision), (entry) => entry.attribution)).toEqual([
      `inherited: no run on merge-base 2c1cb448ba; run ${baseRunIdOf("Repo Sanity")} failure on base tip 7a7a7a7a7a`,
    ]);
    expect(holdReason(decideMergeGate(MergeGateInput.make({ read: observed, options: options() })))).toBe(
      "required-red"
    );
  });

  it("describes a completed base run without a conclusion without treating it as a strict pass", () => {
    const unconcluded = MergeGateBaseRuns.make({
      ...greenBaseRuns,
      checkRuns: A.map(greenBaseRuns.checkRuns, (run) =>
        run.name === "Repo Sanity" ? MergeGateCheckRun.make({ ...run, status: "completed", conclusion: null }) : run
      ),
    });
    const observed = read({ checkRuns: repoSanityRed, baseRuns: O.some(upToDate(unconcluded)) });
    const decision = decideMergeGate(MergeGateInput.make({ read: observed, options: relaxed() }));
    expect(decision._tag).toBe("merge");
    expect(A.map(atMergeOf(decision), (entry) => entry.attribution)).toEqual([
      `inherited: run ${baseRunIdOf("Repo Sanity")} without conclusion on merge-base 2c1cb448ba`,
    ]);
    expect(holdReason(decideMergeGate(MergeGateInput.make({ read: observed, options: options() })))).toBe(
      "required-red"
    );
  });

  // Hosted CI tests the head on the base tip, so a PR behind its base is judged on both commits.
  it("behind its base, a red is inherited only when the check is not green on the merge-base nor on the base tip", () => {
    const tipGreen = MergeGateBaseRuns.make({ ...greenBaseRuns, sha: baseTipSha });
    const redOnMergeBaseOnly = MergeGateBaseEvidence.make({
      mergeBase: runsRedOn(greenBaseRuns, ["Repo Sanity"]),
      baseTip: tipGreen,
    });
    const fixedOnMain = decideMergeGate(
      MergeGateInput.make({
        read: read({ checkRuns: repoSanityRed, baseRuns: O.some(redOnMergeBaseOnly) }),
        options: relaxed(),
      })
    );
    expect(holdReason(fixedOnMain)).toBe("own-red");
    if (fixedOnMain._tag === "hold") {
      expect(fixedOnMain.detail).toBe(
        `Repo Sanity (base run ${baseRunIdOf("Repo Sanity")} green at base tip 7a7a7a7a7a)`
      );
    }
    const redOnTipOnly = MergeGateBaseEvidence.make({
      mergeBase: greenBaseRuns,
      baseTip: runsRedOn(tipGreen, ["Repo Sanity"]),
    });
    const brokeLater = decideMergeGate(
      MergeGateInput.make({
        read: read({ checkRuns: repoSanityRed, baseRuns: O.some(redOnTipOnly) }),
        options: relaxed(),
      })
    );
    expect(holdReason(brokeLater)).toBe("own-red");
    if (brokeLater._tag === "hold") {
      expect(brokeLater.detail).toBe(
        `Repo Sanity (base run ${baseRunIdOf("Repo Sanity")} green at merge-base 2c1cb448ba)`
      );
    }
    const redOnBoth = MergeGateBaseEvidence.make({
      mergeBase: runsRedOn(greenBaseRuns, ["Repo Sanity"]),
      baseTip: runsRedOn(tipGreen, ["Repo Sanity"]),
    });
    const inherited = decideMergeGate(
      MergeGateInput.make({ read: read({ checkRuns: repoSanityRed, baseRuns: O.some(redOnBoth) }), options: relaxed() })
    );
    expect(A.map(atMergeOf(inherited), (entry) => entry.attribution)).toEqual([
      `inherited: run ${baseRunIdOf("Repo Sanity")} failure on merge-base 2c1cb448ba; run ${baseRunIdOf("Repo Sanity")} failure on base tip 7a7a7a7a7a`,
    ]);
    // A base tip still running does not open a window: the merge-base must be red too.
    const tipPending = MergeGateBaseEvidence.make({
      mergeBase: runsRedOn(greenBaseRuns, ["Repo Sanity"]),
      baseTip: MergeGateBaseRuns.make({
        sha: baseTipSha,
        checkRuns: A.map(greenBaseRuns.checkRuns, (run) =>
          run.name === "Repo Sanity" ? MergeGateCheckRun.make({ ...run, status: "queued", conclusion: null }) : run
        ),
      }),
    });
    expect(
      decideMergeGate(
        MergeGateInput.make({
          read: read({ checkRuns: repoSanityRed, baseRuns: O.some(tipPending) }),
          options: relaxed(),
        })
      )._tag
    ).toBe("merge");
    expect(
      holdReason(
        decideMergeGate(
          MergeGateInput.make({
            read: read({
              checkRuns: repoSanityRed,
              baseRuns: MergeGateBaseEvidence.makeOption({ mergeBase: greenBaseRuns, baseTip: tipPending.baseTip }),
            }),
            options: relaxed(),
          })
        )
      )
    ).toBe("own-red");
  });

  it("merges an unblocks-main PR over every red, the PR's own included", () => {
    const decision = decideMergeGate(
      MergeGateInput.make({
        read: read({ checkRuns: repoSanityRed, labels: ["ready-for-heavy", MERGE_GATE_UNBLOCKS_MAIN_LABEL] }),
        options: relaxed(),
      })
    );
    expect(decision._tag).toBe("merge");
    expect(A.map(atMergeOf(decision), (entry) => entry.attribution)).toEqual([
      "inherited: unblocks-main PR, the fix for a red main",
    ]);
  });

  it("an attributed red merges: --tolerate names it, or the PR body's Inherited reds (S11) section does", () => {
    const tolerated = decideMergeGate(
      MergeGateInput.make({
        read: read({ checkRuns: repoSanityRed }),
        options: relaxed({
          tolerate: [MergeGateTolerance.make({ check: "Repo Sanity", attribution: "fix in #2530" })],
        }),
      })
    );
    expect(A.map(atMergeOf(tolerated), (entry) => entry.attribution)).toEqual(["fix in #2530"]);
    const recorded = decideMergeGate(
      MergeGateInput.make({
        read: read({ checkRuns: repoSanityRed, attributedChecks: ["Repo Sanity"] }),
        options: relaxed(),
      })
    );
    expect(A.map(atMergeOf(recorded), (entry) => entry.attribution)).toEqual([
      'inherited: attributed in the PR body ("Inherited reds (S11)")',
    ]);
  });

  it("holds an unattributed red on base-runs-unknown when the merge-base could not be read", () => {
    const decision = decideMergeGate(
      MergeGateInput.make({ read: read({ checkRuns: repoSanityRed, baseRuns: O.none() }), options: relaxed() })
    );
    expect(holdReason(decision)).toBe("base-runs-unknown");
    expect(renderMergeGateDecision(decision)).toContain("base check runs unreadable for Repo Sanity");
    // Attributed reds, and green heads, never need the base.
    expect(
      decideMergeGate(
        MergeGateInput.make({
          read: read({ checkRuns: repoSanityRed, baseRuns: O.none(), attributedChecks: ["Repo Sanity"] }),
          options: relaxed(),
        })
      )._tag
    ).toBe("merge");
    expect(decideMergeGate(MergeGateInput.make({ read: read({ baseRuns: O.none() }), options: relaxed() }))._tag).toBe(
      "merge"
    );
  });

  it("names every own red and ignores optional, pending and inherited ones", () => {
    const runs = A.map(repoSanityRed, (run) =>
      run.name === "Lint" || run.name === "Heavy / Coverage Regression"
        ? MergeGateCheckRun.make({ ...run, conclusion: "failure" })
        : run.name === "Codegen Drift"
          ? MergeGateCheckRun.make({ ...run, status: "in_progress", conclusion: null })
          : run
    );
    const decision = decideMergeGate(
      MergeGateInput.make({ read: read({ checkRuns: runs, baseRuns: baseRedOn("Lint") }), options: relaxed() })
    );
    expect(holdReason(decision)).toBe("own-red");
    if (decision._tag === "hold") {
      expect(decision.detail).toBe(
        `Repo Sanity (base run ${baseRunIdOf("Repo Sanity")} green at merge-base 2c1cb448ba)`
      );
    }
  });

  it("the strict gate is unchanged: a required red holds as required-red whatever the base says", () => {
    expect(
      holdReason(
        decideMergeGate(
          MergeGateInput.make({
            read: read({ checkRuns: repoSanityRed, baseRuns: baseRedOn("Repo Sanity") }),
            options: options(),
          })
        )
      )
    ).toBe("required-red");
  });

  it.each([
    ["success", "merge"],
    ["skipped", "required-red"],
    ["neutral", "required-red"],
    ["cancelled", "required-red"],
  ])("reads the required check Gate that ended %s as %s", (conclusion, answer) => {
    const gate = MergeGateCheckRun.make({ id: 1, name: "Gate", status: "completed", conclusion });
    const decision = decideMergeGate(
      MergeGateInput.make({
        read: read({ requiredContexts: O.some(["Gate"]), checkRuns: [gate] }),
        options: options(),
      })
    );
    expect(holdReason(decision)).toBe(answer);
  });
});

describe("a relaxed merge when the ruleset requires only Gate", () => {
  const gateRun = (conclusion: string) =>
    MergeGateCheckRun.make({ id: 1, name: "Gate", status: "completed", conclusion });
  const redOn = (names: ReadonlyArray<string>) => [
    ...runsRedOn(greenBaseRuns, names).checkRuns,
    gateRun(A.isReadonlyArrayEmpty(names) ? "success" : "failure"),
  ];
  const decide = (
    checkRuns: ReadonlyArray<MergeGateCheckRun>,
    base: ReadonlyArray<MergeGateCheckRun>,
    relaxed = true,
    named: ReadonlyArray<string> = []
  ) =>
    decideMergeGate(
      MergeGateInput.make({
        read: read({
          requiredContexts: O.some(["Gate", "Secret Scanning", "Security"]),
          checkRuns,
          baseRuns: O.some(upToDate(MergeGateBaseRuns.make({ sha: mergeBaseSha, checkRuns: base }))),
        }),
        options: options({
          relaxed,
          tolerate: A.map(named, (check) => MergeGateTolerance.make({ check, attribution: "rate limited" })),
        }),
      })
    );

  it("merges over a check that is red on main too", () => {
    const decision = decide(redOn(["Heavy / Doctest"]), redOn(["Heavy / Doctest"]));
    expect(decision._tag).toBe("merge");
    if (decision._tag !== "merge") return;
    expect(A.map(decision.atMerge, (entry) => [entry.check, entry.required])).toEqual([
      ["Gate", true],
      ["Heavy / Doctest", true],
    ]);
  });

  it("holds on the check that is red only here, although Gate is red on main", () => {
    const decision = decide(redOn(["Heavy / Doctest", "Lint"]), redOn(["Heavy / Doctest"]));
    expect(renderMergeGateDecision(decision)).toBe(
      `#1459 HOLD own-red: Lint (base run ${baseRunIdOf("Lint")} green at merge-base 2c1cb448ba)`
    );
  });

  it("asks for a reason for Gate too when only the check behind it has one", () => {
    const reds = redOn(["Lint"]);
    expect(renderMergeGateDecision(decide(reds, redOn([]), true, ["Lint"]))).toBe(
      "#1459 HOLD own-red: Gate (base run 1 green at merge-base 2c1cb448ba)"
    );
    expect(decide(reds, redOn([]), true, ["Lint", "Gate"])._tag).toBe("merge");
  });

  it("holds on Gate itself when no check behind it is red", () => {
    const decision = decide([...fixtureRuns, gateRun("failure")], redOn([]));
    expect(renderMergeGateDecision(decision)).toBe(
      "#1459 HOLD own-red: Gate (base run 1 green at merge-base 2c1cb448ba)"
    );
  });

  it("holds a strict merge on Gate alone", () => {
    expect(holdReason(decide([...fixtureRuns, gateRun("failure")], redOn([]), false))).toBe("required-red");
  });
});

// #3133 (2026-11-12): a later label's Heavy Admit run skipped, so the ruleset read the
// heavy checks the earlier run reported as "expected" while the gate read them green.
describe("yeet merge-gate shadowed required checks (#3133)", () => {
  // The recorded #1459 head, each run tagged with the suite it reported into on #3133, plus the
  // skipped run's two jobs.
  const suiteRuns = (suiteOf: (name: string) => O.Option<number>) => [
    ...A.map(fixtureRuns, (run) => MergeGateCheckRun.make({ ...run, checkSuiteId: suiteOf(run.name) })),
    ...A.map(skippedSuiteChecks, ({ id, name }) =>
      MergeGateCheckRun.make({
        id,
        name,
        status: "completed",
        conclusion: "skipped",
        checkSuiteId: O.some(SKIPPED_SUITE),
      })
    ),
  ];
  const pr3133Runs = suiteRuns(flow(suiteOfCheck, O.some));
  const shadowRead = (overrides: Partial<Parameters<typeof MergeGateRead.make>[0]> = {}) =>
    read({ checkRuns: pr3133Runs, workflowSuites: pr3133Suites, ...overrides });
  const decide = (observed: MergeGateRead, relaxed = false) =>
    decideMergeGate(MergeGateInput.make({ read: observed, options: options({ relaxed }) }));
  const hiddenOf = (observed: MergeGateRead) =>
    hiddenRequiredChecks(
      RequiredShadowInput.make({
        requiredContexts: requiredContexts,
        checks: A.map(observed.checkRuns, (run) =>
          HeadSuiteCheck.make({
            id: run.id,
            name: run.name,
            checkSuiteId: run.checkSuiteId,
            verdict: run.status !== "completed" ? "pending" : mergeGateGoodConclusion(run.conclusion) ? "green" : "red",
            conclusion: O.fromNullishOr(run.conclusion),
          })
        ),
        suites: observed.workflowSuites,
      })
    );
  const replaced = `replaced by newer ${HEAVY_ADMIT_WORKFLOW} pull_request run ${SKIPPED_RUN} (skipped)`;

  it("names the three heavy checks green only in the replaced suite, and nothing else", () => {
    const shadowed = hiddenOf(shadowRead());
    expect(A.map(shadowed, (entry) => entry.context)).toEqual(SHADOWED_CONTEXTS);
    expect(A.dedupe(A.map(shadowed, (entry) => entry.state))).toEqual(["shadowed"]);
    expect(A.dedupe(A.map(shadowed, (entry) => entry.hiddenIn.checkSuiteId))).toEqual([ADMITTED_SUITE]);
    expect(A.dedupe(A.map(shadowed, (entry) => entry.replacedBy.runId))).toEqual([SKIPPED_RUN]);
    assertSome(A.head(A.map(shadowed, (entry) => entry.replacedBy.conclusion)), O.some("skipped"));
  });

  it("strict: holds required-shadowed naming the checks, the replacing run and the remedy", () => {
    const decision = decide(shadowRead());
    expect(holdReason(decision)).toBe("required-shadowed");
    expect(renderMergeGateDecision(decision)).toBe(
      `#${pullFixture.number} HOLD required-shadowed: required context(s) the ruleset reads as expected: ` +
        `Heavy / Check, Heavy / Docgen, Heavy / Doctest passed only in check suite ${ADMITTED_SUITE}, ${replaced}; ` +
        SHADOWED_REQUIRED_REMEDY
    );
  });

  it("relaxed: merges with every shadowed check attributed and asks for the rules bypass", () => {
    const tolerated = MergeGateTolerance.make({ check: "Heavy / Docgen", attribution: "re-applied in #3135" });
    const decision = decideMergeGate(
      MergeGateInput.make({ read: shadowRead(), options: options({ relaxed: true, tolerate: [tolerated] }) })
    );
    expect(decision._tag).toBe("merge");
    if (decision._tag !== "merge") return;
    const evidence = `shadowed: passed in check suite ${ADMITTED_SUITE}; newer ${HEAVY_ADMIT_WORKFLOW} pull_request run ${SKIPPED_RUN} (skipped) replaced it, so the ruleset reads it as expected`;
    expect(A.map(decision.atMerge, (entry) => [entry.check, entry.state, entry.required, entry.attribution])).toEqual([
      ["Heavy / Check", "shadowed", true, evidence],
      ["Heavy / Docgen", "shadowed", true, "re-applied in #3135"],
      ["Heavy / Doctest", "shadowed", true, evidence],
    ]);
    expect(decision.relaxed).toBe(true);
    assertInclude(renderMergeGateDecision(decision), `GATE-MET (S11)`);
    assertInclude(renderMergeGateDecision(decision), `shadowed at merge: Heavy / Check [${evidence}]`);
  });

  it("one admitted Heavy Admit run only: no hold", () => {
    const observed = shadowRead({
      checkRuns: A.take(pr3133Runs, A.length(fixtureRuns)),
      workflowSuites: [checkSuite, admittedSuite],
    });
    expect(hiddenOf(observed)).toEqual([]);
    expect(decide(observed)._tag).toBe("merge");
  });

  // The heavy checks with one conclusion, all reported into `suite`, ids from `firstId`.
  const heavyRuns = (conclusion: string, suite: number, firstId: number) =>
    A.map(SHADOWED_CONTEXTS, (name, index) =>
      MergeGateCheckRun.make({
        id: firstId + index,
        name,
        status: "completed",
        conclusion,
        checkSuiteId: O.some(suite),
      })
    );

  it("a newer successful run that re-reports the checks: no hold", () => {
    // `skipped` is how a re-report (heavy.yml called with `admitted: false`) reports each lane.
    for (const conclusion of ["success", "skipped"]) {
      const observed = shadowRead({
        checkRuns: [...pr3133Runs, ...heavyRuns(conclusion, LIVE_SUITE, 112231400000)],
        workflowSuites: [...pr3133Suites, liveSuite],
      });
      expect(hiddenOf(observed)).toEqual([]);
      expect(decide(observed)._tag).toBe("merge");
    }
  });

  // rerun-runner-loss re-ran the admitted run after a later run reported the heavy checks: the
  // re-run keeps the older created_at, so its suite stays replaced while its check runs take ids
  // above the live suite's. The gate judges the live run, as the ruleset does.
  const rerunRead = (live: string, copy: string) =>
    shadowRead({
      checkRuns: [
        ...pr3133Runs,
        ...heavyRuns(live, LIVE_SUITE, 112231400000),
        ...heavyRuns(copy, ADMITTED_SUITE, 112231500000),
      ],
      workflowSuites: [...pr3133Suites, liveSuite],
    });

  it("(a) a red copy in a replaced suite, re-run with higher ids, never holds the green live run", () => {
    const observed = rerunRead("success", "failure");
    expect(hiddenOf(observed)).toEqual([]);
    expect(decide(observed)._tag).toBe("merge");
    const relaxed = decide(observed, true);
    expect(relaxed._tag).toBe("merge");
    if (relaxed._tag !== "merge") return;
    expect(relaxed.atMerge).toEqual([]);
  });

  it("(b) a green copy in a replaced suite, re-run with higher ids, never hides the red live run", () => {
    const observed = rerunRead("failure", "success");
    expect(hiddenOf(observed)).toEqual([]);
    const strict = decide(observed);
    expect(holdReason(strict)).toBe("required-red");
    for (const context of SHADOWED_CONTEXTS) assertInclude(renderMergeGateDecision(strict), context);
    // Relaxed mode gets the own-red check (green on the merge-base), so it holds: no merge, no bypass.
    const relaxed = decide(observed, true);
    expect(holdReason(relaxed)).toBe("own-red");
    assertInclude(renderMergeGateDecision(relaxed), `Heavy / Check (base run ${baseRunIdOf("Heavy / Check")} green`);
  });

  it("a newer run still going holds as required-pending, not as a remedy to apply", () => {
    const running = workflowSuite({
      runId: SKIPPED_RUN,
      checkSuiteId: SKIPPED_SUITE,
      createdAt: DateTime.makeUnsafe("2026-11-12T23:28:51Z"),
      status: "in_progress",
      conclusion: O.none(),
    });
    const decision = decide(shadowRead({ workflowSuites: [checkSuite, admittedSuite, running] }));
    expect(holdReason(decision)).toBe("required-pending");
    assertInclude(renderMergeGateDecision(decision), `run ${SKIPPED_RUN} (still in_progress)`);
  });

  it("a red newest run is reported red, not shadowed", () => {
    const red = MergeGateCheckRun.make({
      id: 112231300003,
      name: "Heavy / Check",
      status: "completed",
      conclusion: "failure",
      checkSuiteId: O.some(SKIPPED_SUITE),
    });
    const observed = shadowRead({ checkRuns: [...pr3133Runs, red] });
    expect(A.map(hiddenOf(observed), (entry) => entry.context)).toEqual(["Heavy / Docgen", "Heavy / Doctest"]);
    expect(holdReason(decide(observed))).toBe("required-red");
  });

  // A required red that exists only in a replaced suite is judged red, never dropped: a later
  // label's skipped run must not let a relaxed merge bypass the rules over the PR's own red.
  const hiddenRedRuns = A.map(pr3133Runs, (run) =>
    A.contains(SHADOWED_CONTEXTS, run.name) ? MergeGateCheckRun.make({ ...run, conclusion: "failure" }) : run
  );
  const hiddenRed =
    `Heavy / Check=failure, Heavy / Docgen=failure, Heavy / Doctest=failure failed only in check suite ` +
    `${ADMITTED_SUITE}, ${replaced}`;

  it("one red admitted run, then a later skip run: strict required-red, relaxed own-red, no bypass", () => {
    const observed = shadowRead({ checkRuns: hiddenRedRuns });
    expect(A.dedupe(A.map(hiddenOf(observed), (entry) => entry.state))).toEqual(["red"]);
    expect(renderMergeGateDecision(decide(observed))).toBe(
      `#${pullFixture.number} HOLD required-red: required red in a replaced check suite: ${hiddenRed}`
    );
    // The base is green, so the red is the PR's own: relaxed mode holds, so nothing merges or bypasses.
    const relaxed = decide(observed, true);
    expect(holdReason(relaxed)).toBe("own-red");
    assertInclude(renderMergeGateDecision(relaxed), `Heavy / Check (base run ${baseRunIdOf("Heavy / Check")} green`);
    // A replacing run still going changes nothing: a red copy is red, never pending.
    const running = workflowSuite({ ...skippedSuite, status: "in_progress", conclusion: O.none() });
    const whileRunning = shadowRead({ checkRuns: hiddenRedRuns, workflowSuites: [checkSuite, admittedSuite, running] });
    expect(holdReason(decide(whileRunning))).toBe("required-red");
    expect(holdReason(decide(whileRunning, true))).toBe("own-red");
  });

  it("a hidden red the base shares is attributed only as inherited, like a live red", () => {
    const decision = decideMergeGate(
      MergeGateInput.make({
        read: shadowRead({ checkRuns: hiddenRedRuns, baseRuns: baseRedOn(...SHADOWED_CONTEXTS) }),
        options: options({ relaxed: true }),
      })
    );
    expect(decision._tag).toBe("merge");
    if (decision._tag !== "merge") return;
    expect(
      A.map(decision.atMerge, (entry) => [entry.check, entry.state, Str.startsWith("inherited: ")(entry.attribution)])
    ).toEqual(A.map(SHADOWED_CONTEXTS, (context) => [context, "red", true]));
    expect(decision.relaxed).toBe(true);
  });

  it("green R1, red R2, skip R3: the newest replaced suite's red copy decides, not the green one", () => {
    const redRun = 43329100002;
    const redSuite = 117334700002;
    const r2 = workflowSuite({
      runId: redRun,
      checkSuiteId: redSuite,
      createdAt: DateTime.makeUnsafe("2026-11-12T23:28:10Z"),
      conclusion: O.some("failure"),
    });
    // R1 was re-run after R2, so its green copies carry the highest ids: suite order decides, never id.
    const observed = shadowRead({
      checkRuns: [
        ...pr3133Runs,
        ...heavyRuns("failure", redSuite, 112231400000),
        ...heavyRuns("success", ADMITTED_SUITE, 112231500000),
      ],
      workflowSuites: [checkSuite, admittedSuite, r2, skippedSuite],
    });
    expect(A.map(hiddenOf(observed), (entry) => [entry.context, entry.state, entry.hiddenIn.runId])).toEqual(
      A.map(SHADOWED_CONTEXTS, (context) => [context, "red", redRun])
    );
    expect(holdReason(decide(observed))).toBe("required-red");
    expect(holdReason(decide(observed, true))).toBe("own-red");
  });

  // The ruleset reads required contexts only, so an optional check keeps origin/main's view, its
  // newest run over every suite: a red the admitted run reported stays red after a later skip.
  const lintPolicyRed = A.map(pr3133Runs, (run) =>
    run.name === "Heavy / Lint Policy" ? MergeGateCheckRun.make({ ...run, conclusion: "failure" }) : run
  );

  it("an optional red in the replaced admitted suite is recorded when relaxed and held when strict", () => {
    const relaxed = decide(shadowRead({ checkRuns: lintPolicyRed }), true);
    expect(relaxed._tag).toBe("merge");
    if (relaxed._tag !== "merge") return;
    expect(
      A.map(
        A.filter(relaxed.atMerge, (entry) => entry.state === "red"),
        (entry) => [entry.check, entry.required, entry.attribution]
      )
    ).toEqual([["Heavy / Lint Policy", false, MERGE_GATE_S11_DEFAULT_ATTRIBUTION]]);
    assertInclude(
      renderMergeGateDecision(relaxed),
      `reds at merge: Heavy / Lint Policy [${MERGE_GATE_S11_DEFAULT_ATTRIBUTION}] shadowed at merge: Heavy / Check`
    );
    // On the #3133 shape itself the shadowed required lanes hold strict mode first.
    expect(holdReason(decide(shadowRead({ checkRuns: lintPolicyRed })))).toBe("required-shadowed");
    // With the required lanes live (Check's own heavy run reported them, and Lint Policy, green
    // before the admitted run's newer red), strict holds the optional red where origin/main did.
    const checkSuiteLanes = A.map([...SHADOWED_CONTEXTS, "Heavy / Lint Policy"], (name, index) =>
      MergeGateCheckRun.make({
        id: 112226500000 + index,
        name,
        status: "completed",
        conclusion: "success",
        checkSuiteId: O.some(CHECK_SUITE),
      })
    );
    const strict = shadowRead({ checkRuns: [...lintPolicyRed, ...checkSuiteLanes] });
    expect(hiddenOf(strict)).toEqual([]);
    expect(renderMergeGateDecision(decide(strict))).toBe(
      `#${pullFixture.number} HOLD red: red, attribute it before tolerating: Heavy / Lint Policy`
    );
  });

  it("a check whose suite no Actions run owns, or that names no suite, is unaffected", () => {
    const otherApp = 990000000001;
    for (const suiteOf of [
      (name: string) => (A.contains(SHADOWED_CONTEXTS, name) ? O.some(otherApp) : O.some(CHECK_SUITE)),
      (name: string) => (A.contains(SHADOWED_CONTEXTS, name) ? O.none() : O.some(CHECK_SUITE)),
    ]) {
      const observed = shadowRead({ checkRuns: suiteRuns(suiteOf) });
      expect(hiddenOf(observed)).toEqual([]);
      expect(decide(observed)._tag).toBe("merge");
    }
  });

  it("a newer run of another event (push) does not shadow the pull_request suite", () => {
    const pushRun = workflowSuite({ ...skippedSuite, event: "push" });
    const observed = shadowRead({ workflowSuites: [checkSuite, admittedSuite, pushRun] });
    expect(hiddenOf(observed)).toEqual([]);
    expect(decide(observed)._tag).toBe("merge");
  });

  it("orders runs by creation, then run id, per workflow and event", () => {
    // Same instant: the higher run id is the newer run.
    const tied = workflowSuite({ ...skippedSuite, createdAt: admittedSuite.createdAt });
    expect(
      A.map(hiddenOf(shadowRead({ workflowSuites: [checkSuite, admittedSuite, tied] })), (e) => e.context)
    ).toEqual(SHADOWED_CONTEXTS);
    // An older run listed last never replaces a newer one, and the Check run never shadows a Heavy Admit suite.
    expect(hiddenOf(shadowRead({ workflowSuites: [skippedSuite, checkSuite, admittedSuite] }))).toHaveLength(3);
  });
});

it("keeps only suites reported on the requested head", () => {
  const run = GithubWorkflowRunRecord.make({
    headBranch: O.some("feature"),
    id: 9,
    name: "Check",
    status: "completed",
    conclusion: O.some("success"),
    headSha: "abc",
    checkSuiteId: O.some(90),
    path: ".github/workflows/check.yml",
    event: "pull_request",
    createdAt: DateTime.makeUnsafe("2026-11-12T23:20:00Z"),
  });
  const noSuite = GithubWorkflowRunRecord.make({ ...run, checkSuiteId: O.none() });
  expect(headWorkflowSuites([run, noSuite], "abc")).toMatchObject([{ runId: 9, checkSuiteId: 90 }]);
  expect(headWorkflowSuites("def")([run])).toEqual([]);
});
