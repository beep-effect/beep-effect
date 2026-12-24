import { ciFailureCauses, ciLastStepOutput } from "@beep/repo-cli/commands/Ci";
import { describe, it } from "@effect/vitest";
import { assertNone, assertSome, deepStrictEqual } from "@effect/vitest/utils";
import * as A from "effect/Array";

const causesOf = (lines: ReadonlyArray<string>) =>
  A.map(ciFailureCauses(A.join(lines, "\n")), ({ source, lines }) => ({ source, lines }));

const findingsOf = (lines: ReadonlyArray<string>) =>
  A.flatMap(ciFailureCauses(A.join(lines, "\n")), (cause) => cause.findings);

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

  it("reads several tasks of one Failed line, and skips one that printed nothing", () => {
    deepStrictEqual(
      causesOf(["@beep/a:check: a is red", "//:lint: b is red", " Failed:    @beep/a#check, //#lint, @beep/c#check"]),
      [
        { source: "@beep/a#check", lines: ["a is red"] },
        { source: "//#lint", lines: ["b is red"] },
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
