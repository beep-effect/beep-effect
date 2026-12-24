import { ciFailureCauses, ciLastStepOutput } from "@beep/repo-cli/commands/Ci";
import { describe, it } from "@effect/vitest";
import { assertNone, assertSome, deepStrictEqual } from "@effect/vitest/utils";
import * as A from "effect/Array";

const causesOf = (
  lines: ReadonlyArray<string>
): ReadonlyArray<{ readonly source: string; readonly lines: ReadonlyArray<string> }> =>
  A.map(ciFailureCauses(A.join(lines, "\n")), ({ source, lines }) => ({ source, lines }));

const findingsOf = (lines: ReadonlyArray<string>) =>
  A.flatMap(ciFailureCauses(A.join(lines, "\n")), (cause) => cause.findings);

const silent = (source: string) => ({ source, lines: ["printed nothing that names its failure"] });

const lintPolicyLog = [
  "[beep-cli] ci:lint-policy: running 1 streaming step(s)",
  "//:lint:schema-first: [schema-first] crispening_policy_exempt=10",
  "//:lint:effect-vitest: cache bypass, force executing 0d1b0d5fd1f4a7c2",
  "//:lint:effect-vitest: $ bun run beep lint effect-vitest",
  "//:lint:effect-vitest: [effect-vitest] 1 new finding(s)",
  "//:lint:effect-vitest: [effect-vitest]   packages/tooling/tool/cli/test/accounts-t3-usage.test.ts: 1 new finding(s)",
  "//:lint:effect-vitest: ",
  '//:lint:effect-vitest: error: script "lint:effect-vitest" exited with code 1',
  " Failed:    //#lint:effect-vitest",
  "\u001B[31m//:lint:oxlint: ::error file=test/accounts-t3-usage.test.ts,line=126,endLine=126,col=54,endColumn=68,title=beep(no-inline-schema-compile)::test/accounts-t3-usage.test.ts:126:54: Hoist the schema\u001B[0m",
  "//:lint:oxlint: Found 15643 warnings and 1 error.",
  "//:lint:typos: ok",
  " Failed:    //#lint:oxlint",
  "[beep-cli]   lint:policy:medium: exit 1",
  "[beep-cli] ci:lint-policy: failed in 219609.70625ms",
];

describe("ciFailureCauses", () => {
  it("names each failing Turbo task with its own lines, and leaves the step around them out", () => {
    deepStrictEqual(causesOf(lintPolicyLog), [
      {
        source: "//#lint:effect-vitest",
        lines: [
          "[effect-vitest] 1 new finding(s)",
          "[effect-vitest]   packages/tooling/tool/cli/test/accounts-t3-usage.test.ts: 1 new finding(s)",
        ],
      },
      {
        source: "//#lint:oxlint",
        lines: [
          "[beep(no-inline-schema-compile)] test/accounts-t3-usage.test.ts:126:54: Hoist the schema",
          "Found 15643 warnings and 1 error.",
        ],
      },
    ]);
    deepStrictEqual(findingsOf(lintPolicyLog), [
      "[beep(no-inline-schema-compile)] test/accounts-t3-usage.test.ts:126:54: Hoist the schema",
    ]);
  });

  it("reads several tasks of one Failed line, and names one that printed nothing as silent", () => {
    deepStrictEqual(
      causesOf(["@beep/a:check: a is red", "//:lint: b is red", " Failed:    @beep/a#check, //#lint, @beep/c#check"]),
      [
        { source: "@beep/a#check", lines: ["a is red"] },
        { source: "//#lint", lines: ["b is red"] },
        silent("@beep/c#check"),
      ]
    );
  });

  it("names a failing repo CLI step by what it printed after it started", () => {
    deepStrictEqual(
      causesOf([
        "[beep-cli] repo-sanity:bun-audit: bun audit",
        "no vulnerabilities",
        "[beep-cli] lint:schema-catalog: bun run beep lint schema-catalog",
        "$ bun run beep lint schema-catalog",
        "[schema-catalog] stale standards/schema-catalog/@beep/repo-cli.generated.jsonc",
        "[beep-cli] lint:schema-catalog: failed in 1621.095502ms",
        "[beep-cli] lint:other: failed in 3ms",
      ]),
      [
        {
          source: "lint:schema-catalog",
          lines: ["[schema-catalog] stale standards/schema-catalog/@beep/repo-cli.generated.jsonc"],
        },
      ]
    );
  });

  describe("steps of a concurrent group", () => {
    const groupLog = (doctorOutput: ReadonlyArray<string>) => [
      "[beep-cli] ci:lint-policy: running 1 streaming step(s)",
      "[beep-cli] ci:lint-policy: bun run beep quality lint-policy",
      "//:lint:typos: src/green.ts:1:1 only a warning",
      "[beep-cli] lint:policy: running 3 step(s) with concurrency 3",
      "[beep-cli] lint:policy:light: bunx turbo run lint:typos",
      "[beep-cli] knowledge:doctor: bun run beep knowledge doctor",
      "[beep-cli] lint:policy:quiet: bun run quiet",
      "[beep-cli] knowledge:doctor: done in 900.5ms",
      "[beep-cli] lint:policy:quiet: done in 901ms",
      "[beep-cli] lint:policy:light: done in 61234ms",
      "[beep-cli] lint:policy:light output:",
      "src/green.ts:1:1 only a warning",
      ...doctorOutput,
      "[beep-cli] lint:policy: failed 2 step(s)",
      "[beep-cli]   knowledge:doctor: exit 1",
      "[beep-cli]     command: bun run beep knowledge doctor",
      "[beep-cli]   lint:policy:quiet: exit 1",
      "[beep-cli]     command: bun run quiet",
      "[beep-cli] ci:lint-policy: failed in 62000ms",
    ];

    it("names the failing step by its own output block, not the lane around it, and a silent one", () => {
      const broken = "docs/runbooks/agent-pools.md: broken link ./gone.md";
      deepStrictEqual(causesOf(groupLog(["[beep-cli] knowledge:doctor output:", broken])), [
        { source: "knowledge:doctor", lines: [broken] },
        silent("lint:policy:quiet"),
      ]);
    });

    it("ends a step's block at the next step's, and names a group inside it by the inner step", () => {
      const inner = [
        "[beep-cli] knowledge:doctor output:",
        "[beep-cli] doctor: running 1 step(s) with concurrency 1",
        "[beep-cli] doctor:links: bun run links",
        "[beep-cli] doctor:links: done in 3ms",
        "[beep-cli] doctor:links output:",
        "./gone.md is broken",
        "[beep-cli] doctor: failed 1 step(s)",
        "[beep-cli]   doctor:links: exit 1",
        "[beep-cli]     command: bun run links",
        "[beep-cli] lint:policy:light output:",
        "src/green.ts:2:1 only a warning",
      ];
      deepStrictEqual(causesOf(groupLog(inner)), [
        { source: "doctor:links", lines: ["./gone.md is broken"] },
        silent("lint:policy:quiet"),
      ]);
    });
  });

  it("keeps an error whose path is under node_modules, and a step's own count of failures", () => {
    deepStrictEqual(
      causesOf([
        "[beep-cli] repo:load: bun run load",
        "error: Cannot find module '/w/node_modules/effect/dist/index.js'",
        "    at load (/w/node_modules/bun/loader.js:3:1)",
        "Failed: 3",
        "[beep-cli] repo:load: failed in 40ms",
        "[beep-cli] repo:quiet: bun run quiet",
        "[beep-cli] repo:quiet: failed in 4ms",
      ]),
      [
        {
          source: "repo:load",
          lines: ["error: Cannot find module '/w/node_modules/effect/dist/index.js'", "Failed: 3"],
        },
        silent("repo:quiet"),
      ]
    );
  });

  it("keeps what a step printed before a line under its own label, and starts a rerun at its own launch", () => {
    deepStrictEqual(
      causesOf([
        "[beep-cli] coverage:affected: bun run coverage",
        "first attempt",
        "[beep-cli] coverage:affected: failed in 4ms",
        "[beep-cli] coverage:affected: bun run coverage",
        "TypeError: no floor",
        "[beep-cli] coverage:affected: selected 3 packages",
        "[beep-cli] coverage:affected: failed in 5ms",
      ]),
      [
        { source: "coverage:affected", lines: ["first attempt"] },
        {
          source: "coverage:affected",
          lines: ["TypeError: no floor", "[beep-cli] coverage:affected: selected 3 packages"],
        },
      ]
    );
  });

  it("starts at the group's own line when a lane prints no launch", () => {
    deepStrictEqual(
      causesOf(["[beep-cli] ci:lane: running 1 streaming step(s)", "boom", "[beep-cli] ci:lane: failed in 4ms"]),
      [{ source: "ci:lane", lines: ["boom"] }]
    );
  });

  it("puts a setup error printed above the first failed test after that test", () => {
    deepStrictEqual(
      causesOf([
        "[beep-cli] ci:test: vitest run",
        "Error: global setup could not reach the database",
        " ✓ test/a.test.ts (3 tests)",
        " FAIL  test/b.test.ts > reads",
        "[beep-cli] ci:test: failed in 5ms",
      ]),
      [
        {
          source: "ci:test",
          lines: [" FAIL  test/b.test.ts > reads", "Error: global setup could not reach the database"],
        },
      ]
    );
  });

  it.each([
    "[roadmap] advisories (non-fatal):",
    "[goals:doctor] inherited baseline findings (non-fatal, burn down over time):",
    "[explore:check] findings (advisory):",
    "[coverage-ratchet] package(s) without baseline entry (warning only):",
  ])("does not read %s as a cause", (heading) => {
    deepStrictEqual(causesOf([heading, "  - goals/x stale"]), []);
  });

  describe("steps a group launched together", () => {
    const launches = [
      "[beep-cli] ci:docs-policy: running 2 streaming step(s)",
      "[beep-cli] ci:docs-policy:tasks: bunx turbo run lint:jsdoc lint:docs",
      "[beep-cli] ci:docs-policy:knowledge-doctor: bun run beep knowledge doctor ci --base origin/main",
    ];
    const turbo = [
      "//:lint:docs: ok",
      "//:lint:jsdoc: src/a.ts:3:1 missing @since",
      " Failed:    //#lint:jsdoc",
      "[beep-cli] ci:docs-policy:tasks: failed in 61234.5ms",
    ];
    const doctor = [
      "$ bun run packages/tooling/tool/cli/src/bin.ts knowledge doctor ci --base origin/main",
      "[knowledge-doctor] docs/runbooks/agent-pools.md: broken link ./gone.md",
      "[beep-cli] ci:docs-policy:knowledge-doctor: failed in 4321ms",
    ];
    const turboCause = { source: "//#lint:jsdoc", lines: ["src/a.ts:3:1 missing @since"] };
    const doctorCause = {
      source: "ci:docs-policy:knowledge-doctor",
      lines: ["[knowledge-doctor] docs/runbooks/agent-pools.md: broken link ./gone.md"],
    };

    it("names both causes, whichever step finishes first", () => {
      deepStrictEqual(causesOf([...launches, ...turbo, ...doctor]), [turboCause, doctorCause]);
      deepStrictEqual(causesOf([...launches, ...doctor, ...turbo]), [turboCause, doctorCause]);
    });

    it("leaves a green sibling's output out of the red step's cause", () => {
      const green = ["//:lint:docs: ok", "[beep-cli] ci:docs-policy:tasks: ok in 61234.5ms"];
      deepStrictEqual(causesOf([...launches, ...green, ...doctor]), [doctorCause]);
      deepStrictEqual(causesOf([...launches, ...doctor, ...green]), [doctorCause]);
    });

    it("reads a held-back step from its own output line when neighbours start and finish while it runs", () => {
      deepStrictEqual(
        causesOf([
          "[beep-cli] ci:repo-sanity: running 5 streaming step(s)",
          "[beep-cli] ci:repo-sanity: bun run beep quality github-checks repo-sanity --collect-all",
          "[beep-cli] ci:repo-sanity:repo-scans: bun run vitest run",
          "[beep-cli] lint:model-first: bun run beep lint model-first",
          "[beep-cli] lint:model-first output:",
          "  - 12 boundaries hold",
          "[beep-cli] lint:model-first: ok in 900ms",
          "[beep-cli] lint:comment-law: bun run beep laws comments --check",
          "[beep-cli] ci:repo-sanity output:",
          "[beep-cli] repo-sanity:versions: bun run version-sync",
          "bun is 1.3 here and 1.4 there",
          "[beep-cli] repo-sanity:versions: failed in 12ms",
          "[beep-cli] repo-sanity:syncpack: bunx syncpack lint",
          "[beep-cli] repo-sanity:syncpack: ok in 13ms",
          "[beep-cli] ci:repo-sanity: failed in 68000ms",
          "[beep-cli] lint:coverage-owners: bun run beep lint coverage-owners",
          "[beep-cli] ci:repo-sanity:repo-scans output:",
          "test/census.test.ts is green",
          "[beep-cli] ci:repo-sanity:repo-scans: ok in 69000ms",
          "[beep-cli] lint:comment-law output:",
          "src/a.ts holds a new comment",
          "[beep-cli] lint:comment-law: failed in 22000ms",
          "[beep-cli] lint:coverage-owners output:",
          "",
          "[beep-cli] lint:coverage-owners: failed in 6000ms",
        ]),
        [
          { source: "repo-sanity:versions", lines: ["bun is 1.3 here and 1.4 there"] },
          { source: "lint:comment-law", lines: ["src/a.ts holds a new comment"] },
          silent("lint:coverage-owners"),
        ]
      );
    });

    it("still leaves a step out when a step it started itself failed", () => {
      deepStrictEqual(
        causesOf([
          "[beep-cli] ci:repo-sanity: running 2 streaming step(s)",
          "[beep-cli] repo-sanity:lint: bun run beep lint all",
          "$ bun run packages/tooling/tool/cli/src/bin.ts lint all",
          "[beep-cli] lint:all: running 1 streaming step(s)",
          "[beep-cli] lint:tooling: bun run beep lint tooling",
          "stale tooling catalog",
          "[beep-cli] lint:tooling: failed in 12ms",
          "[beep-cli] repo-sanity:lint: failed in 20ms",
        ]),
        [{ source: "lint:tooling", lines: ["stale tooling catalog"] }]
      );
    });
  });

  it("starts a test task's cause at its first failed test", () => {
    deepStrictEqual(
      causesOf([
        "[beep-cli] ci:test: vitest run",
        " ✓ test/agent-runs.test.ts (3 tests)",
        " FAIL  test/root-tasks-turbo-inputs.test.ts > locks the selected source tasks",
        "AssertionError: expected '6416b8051e15' to be 'a020f5744a0e'",
        " ❯ test/root-tasks-turbo-inputs.test.ts:711:35",
        " ❯ runLoop ../../../../node_modules/effect/src/internal/effect.ts:741:43",
        "[beep-cli] ci:test: failed in 308370ms",
      ]),
      [
        {
          source: "ci:test",
          lines: [
            " FAIL  test/root-tasks-turbo-inputs.test.ts > locks the selected source tasks",
            "AssertionError: expected '6416b8051e15' to be 'a020f5744a0e'",
            " ❯ test/root-tasks-turbo-inputs.test.ts:711:35",
          ],
        },
      ]
    );
  });

  it("names a ratchet's finding list with its detail lines, and leaves advisory and empty lists out", () => {
    const drop = "  - @beep/repo-cli (src/Palantiri.service.ts) branches: 96.42 < 100";
    const detail = "    uncovered branches at src/Palantiri.service.ts:41-42,60";
    deepStrictEqual(
      causesOf([
        "[coverage-minimum] named follow-up debt (non-blocking; committed monotonic floors still apply):",
        "  - @beep/debt (packages/debt) L/S/B/F 10/10/10/10: Dedicated follow-up.",
        "[knowledge-doctor] promoted:",
        "[coverage-ratchet] coverage regression(s) detected:",
        drop,
        detail,
        "[coverage-ratchet] raise tests to the floor.",
      ]),
      [{ source: "coverage-ratchet", lines: ["[coverage-ratchet] coverage regression(s) detected:", drop, detail] }]
    );
  });

  it("prints a finding list once when a failing step already printed it", () => {
    const heading = "[comment-law] 1 comment(s) introduced since the merge base:";
    const finding = "  - packages/a/test/a.test.ts:235  prose";
    deepStrictEqual(
      causesOf([
        "[beep-cli] lint:comment-law: beep laws comments",
        heading,
        finding,
        "[beep-cli] lint:comment-law: failed in 4ms",
      ]),
      [{ source: "lint:comment-law", lines: [heading, finding] }]
    );
  });

  it("completes an annotation whose message has no position or title", () => {
    deepStrictEqual(causesOf(["//:lint: ::error file=src/a.ts,line=3,col=1::unused import", " Failed:    //#lint"]), [
      { source: "//#lint", lines: ["src/a.ts:3: unused import"] },
    ]);
  });

  it("finds no cause in a log with none of the shapes", () => {
    deepStrictEqual(causesOf(["Error: connect ECONNREFUSED 127.0.0.1:5432"]), []);
  });
});

describe("ciLastStepOutput", () => {
  const scan = [
    "2026-12-24T00:20:30.0000000Z ##[group]Run google/osv-scanner-action",
    "2026-12-24T00:20:42.0473062Z | https://osv.dev/GHSA-42h4-gpjh-8xhf | 7.5  | npm | domutils | 3.2.2 |",
    "2026-12-24T00:20:42.0478329Z Exit code: 1",
  ];
  const output = A.join(
    [
      "Run google/osv-scanner-action",
      "| https://osv.dev/GHSA-42h4-gpjh-8xhf | 7.5  | npm | domutils | 3.2.2 |",
      "Exit code: 1",
    ],
    "\n"
  );

  it("returns the last step before cleanup, or to the end of a log without one", () => {
    const earlier = ["\uFEFF2026-12-24T00:20:20.0000000Z ##[group]Run actions/checkout", "2026-12-24T00:20:21.0Z done"];
    assertSome(
      ciLastStepOutput(
        A.join([...earlier, ...scan, "2026-12-24T00:20:42.1075536Z Post job cleanup.", "git version 2.56.1"], "\n")
      ),
      output
    );
    assertSome(ciLastStepOutput(A.join([...earlier, ...scan], "\n")), output);
  });

  it("returns nothing for a log that starts no step", () => {
    assertNone(ciLastStepOutput("2026-12-24T00:20:20.0000000Z Current runner version: '2.339.1'"));
  });
});
